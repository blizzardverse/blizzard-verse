import yauzl, { type Entry, type ZipFile } from "yauzl";
import type { Readable } from "node:stream";
import { manifestSchema, type GameManifest } from "@/server/services/games/manifest";
import { contentTypeFor, extensionOf, isSafeKey } from "@/server/storage/keys";
import { PACKAGE_EXTENSIONS, sniffMismatch } from "./sniff";

/**
 * In-memory ZIP validation for game packages. Nothing is ever written to
 * disk; every byte is counted while inflating so a decompression bomb is
 * stopped as soon as it crosses a limit, regardless of what the headers claim.
 */

export interface ZipLimits {
  maxZipBytes: number;
  maxFiles: number;
  maxFileBytes: number;
  maxTotalBytes: number;
  /** Max uncompressed/compressed ratio for any entry larger than 1 MiB. */
  maxRatio: number;
}

export const DEFAULT_ZIP_LIMITS: ZipLimits = {
  maxZipBytes: 50 * 1024 * 1024,
  maxFiles: 2000,
  maxFileBytes: 50 * 1024 * 1024,
  maxTotalBytes: 200 * 1024 * 1024,
  maxRatio: 100,
};

export interface PackageFile {
  path: string;
  bytes: Buffer;
  contentType: string;
}

export interface ValidatedPackage {
  files: PackageFile[];
  entry: string;
  manifest: GameManifest | null;
  rawManifest: Record<string, unknown> | null;
  totalBytes: number;
  strippedPrefix: string | null;
}

export class PackageValidationError extends Error {
  constructor(public readonly errors: string[]) {
    super(errors[0] ?? "Invalid package");
    this.name = "PackageValidationError";
  }
}

const JUNK = /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/;
const S_IFMT = 0o170000;
const S_IFREG = 0o100000;
const S_IFDIR = 0o040000;
const S_IFLNK = 0o120000;
const MAX_ERRORS = 50;
const RATIO_MIN_BYTES = 1024 * 1024;

/** Returns null when the path is acceptable, else a reason. Exported for tests. */
export function checkEntryPath(name: string): string | null {
  if (name.includes("\u0000")) return "contains a NUL byte";
  if (name.includes("\\")) return "contains a backslash";
  if (name.startsWith("/")) return "is an absolute path";
  if (/^[a-zA-Z]:/.test(name)) return "has a drive letter";
  const body = name.endsWith("/") ? name.slice(0, -1) : name;
  const segs = body.split("/");
  if (segs.some((s) => s === "..")) return "contains '..' (path traversal)";
  if (segs.some((s) => s === "." || s === "")) return "contains an empty or '.' segment";
  if (!isSafeKey(`games/x/${body}`)) return "contains characters that are not allowed";
  return null;
}

function openZip(buf: Buffer): Promise<ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buf, { lazyEntries: true, validateEntrySizes: true, decodeStrings: true, strictFileNames: true, autoClose: false }, (err, zf) => {
      if (err || !zf) reject(err ?? new Error("open failed"));
      else resolve(zf);
    });
  });
}

function openStream(zf: ZipFile, entry: Entry): Promise<Readable> {
  return new Promise((resolve, reject) => {
    zf.openReadStream(entry, (err, stream) => (err || !stream ? reject(err ?? new Error("stream failed")) : resolve(stream)));
  });
}

class LimitExceeded extends Error {}

async function readLimited(stream: Readable, perFileLeft: number, totalLeft: number, label: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of stream) {
      const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      size += b.length;
      if (size > perFileLeft) throw new LimitExceeded(`${label}: file exceeds the per-file size limit while decompressing`);
      if (size > totalLeft) throw new LimitExceeded(`${label}: package exceeds the total uncompressed size limit while decompressing`);
      chunks.push(b);
    }
  } finally {
    stream.destroy();
  }
  return Buffer.concat(chunks, size);
}

/** Iterate entries one at a time (lazyEntries), awaiting the handler before reading the next. */
function forEachEntry(zf: ZipFile, handler: (entry: Entry) => Promise<"continue" | "stop">): Promise<void> {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (err?: unknown) => {
      if (done) return;
      done = true;
      zf.removeAllListeners("entry");
      if (err) reject(err);
      else resolve();
    };
    zf.on("error", (err: unknown) => finish(err));
    zf.on("end", () => finish());
    zf.on("entry", (entry: Entry) => {
      handler(entry).then(
        (r) => (r === "stop" ? finish() : zf.readEntry()),
        (err: unknown) => finish(err),
      );
    });
    zf.readEntry();
  });
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function validateZipBuffer(zip: Buffer, limits: ZipLimits = DEFAULT_ZIP_LIMITS): Promise<ValidatedPackage> {
  if (zip.length === 0) throw new PackageValidationError(["The upload is empty."]);
  if (zip.length > limits.maxZipBytes) throw new PackageValidationError([`ZIP is larger than the ${limits.maxZipBytes} byte limit.`]);

  let zf: ZipFile;
  try {
    zf = await openZip(zip);
  } catch {
    throw new PackageValidationError(["Not a valid ZIP archive."]);
  }

  const errors: string[] = [];
  const addError = (e: string) => {
    if (errors.length < MAX_ERRORS) errors.push(e);
  };
  if (zf.entryCount > limits.maxFiles * 2 + 64) {
    zf.close();
    throw new PackageValidationError([`Too many entries (${zf.entryCount}); the limit is ${limits.maxFiles} files.`]);
  }

  const files: PackageFile[] = [];
  const seen = new Set<string>();
  let fileCount = 0;
  let declaredTotal = 0;
  let actualTotal = 0;

  try {
    await forEachEntry(zf, async (entry) => {
      const name = entry.fileName;
      if (entry.fileNameRaw.includes(0)) {
        addError(`An entry name contains a NUL byte.`);
        return "continue";
      }
      if (JUNK.test(name)) return "continue";
      const pathErr = checkEntryPath(name);
      if (pathErr) {
        addError(`${name}: ${pathErr}.`);
        return "continue";
      }
      const mode = (entry.externalFileAttributes >>> 16) & 0xffff;
      const type = mode & S_IFMT;
      if (type === S_IFLNK) {
        addError(`${name}: symbolic links are not allowed.`);
        return "continue";
      }
      const isDir = name.endsWith("/") || type === S_IFDIR;
      if (isDir) return "continue";
      if (type !== 0 && type !== S_IFREG) {
        addError(`${name}: special files are not allowed.`);
        return "continue";
      }
      if (entry.isEncrypted()) {
        addError(`${name}: encrypted entries are not allowed.`);
        return "continue";
      }
      if (entry.compressionMethod !== 0 && entry.compressionMethod !== 8) {
        addError(`${name}: unsupported compression method ${entry.compressionMethod}.`);
        return "continue";
      }

      fileCount++;
      if (fileCount > limits.maxFiles) {
        addError(`Too many files; the limit is ${limits.maxFiles}.`);
        return "stop";
      }

      const norm = name.normalize("NFC").toLowerCase();
      if (seen.has(norm)) {
        addError(`${name}: duplicate path.`);
        return "continue";
      }
      seen.add(norm);

      const ext = extensionOf(name);
      if (!ext || !PACKAGE_EXTENSIONS.has(ext)) {
        addError(`${name}: file type ${ext ? `.${ext}` : "(no extension)"} is not allowed.`);
        return "continue";
      }

      if (entry.uncompressedSize > limits.maxFileBytes) {
        addError(`${name}: file is larger than the ${limits.maxFileBytes} byte limit.`);
        return "stop";
      }
      declaredTotal += entry.uncompressedSize;
      if (declaredTotal > limits.maxTotalBytes) {
        addError(`Package is larger than the ${limits.maxTotalBytes} byte uncompressed limit.`);
        return "stop";
      }
      if (entry.uncompressedSize > 0 && entry.compressedSize === 0) {
        addError(`${name}: invalid compressed size.`);
        return "stop";
      }
      if (entry.uncompressedSize >= RATIO_MIN_BYTES && entry.uncompressedSize / entry.compressedSize > limits.maxRatio) {
        addError(`${name}: suspicious compression ratio (possible decompression bomb).`);
        return "stop";
      }
      // Don't spend CPU inflating content once the package is already rejected.
      if (errors.length > 0) return "continue";

      let bytes: Buffer;
      try {
        const stream = await openStream(zf, entry);
        bytes = await readLimited(stream, limits.maxFileBytes, limits.maxTotalBytes - actualTotal, name);
      } catch (err) {
        if (err instanceof LimitExceeded) addError(`${err.message} (possible decompression bomb).`);
        else addError(`${name}: could not be read (${errMessage(err)}).`);
        return "stop";
      }
      actualTotal += bytes.length;
      const mismatch = sniffMismatch(ext, bytes);
      if (mismatch) {
        addError(`${name}: ${mismatch}.`);
        return "continue";
      }
      files.push({ path: name, bytes, contentType: contentTypeFor(name) });
      return "continue";
    });
  } catch (err) {
    // yauzl rejects some names itself (absolute, "..", backslash) and corrupt structures.
    addError(`Invalid ZIP entry: ${errMessage(err)}.`);
  } finally {
    zf.close();
  }

  if (errors.length > 0) throw new PackageValidationError(errors);
  if (files.length === 0) throw new PackageValidationError(["The package contains no files."]);

  // Auto-detect a single top-level folder (e.g. my-game/index.html) and strip it.
  let strippedPrefix: string | null = null;
  const first = files[0]?.path.split("/")[0];
  if (first && files.every((f) => f.path.includes("/") && f.path.split("/")[0] === first)) {
    strippedPrefix = `${first}/`;
    for (const f of files) f.path = f.path.slice(strippedPrefix.length);
  }

  const byPath = new Map(files.map((f) => [f.path, f]));
  let manifest: GameManifest | null = null;
  let rawManifest: Record<string, unknown> | null = null;
  const manifestFile = byPath.get("manifest.json");
  if (manifestFile) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(manifestFile.bytes.toString("utf8"));
    } catch {
      throw new PackageValidationError(["manifest.json is not valid JSON."]);
    }
    const res = manifestSchema.safeParse(parsed);
    if (!res.success) {
      throw new PackageValidationError(res.error.issues.slice(0, 10).map((i) => `manifest.json: ${i.path.join(".") || "(root)"}: ${i.message}`));
    }
    manifest = res.data;
    rawManifest = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  }

  const entry = manifest?.entry ?? "index.html";
  if (extensionOf(entry) !== "html") throw new PackageValidationError([`Entry file ${entry} must be an .html file.`]);
  if (!byPath.has(entry)) throw new PackageValidationError([`Entry file ${entry} is missing from the package.`]);

  return { files, entry, manifest, rawManifest, totalBytes: actualTotal, strippedPrefix };
}
