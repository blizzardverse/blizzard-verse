import "server-only";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { randomBytes } from "node:crypto";
import type { PutOptions, StorageDriver } from "./types";
import { assertSafeKey, UnsafeKeyError } from "./keys";

/**
 * Filesystem driver for development. Every key is validated and the resolved
 * path is re-checked to be inside the root, so traversal is impossible even
 * if a validation rule were relaxed later.
 */
export class LocalStorageDriver implements StorageDriver {
  private readonly root: string;

  constructor(rootDir: string) {
    this.root = resolve(rootDir);
  }

  private pathFor(key: string, opts: { allowTrailingSlash?: boolean } = {}): string {
    assertSafeKey(key, opts);
    const full = resolve(this.root, key);
    if (full !== this.root && !full.startsWith(this.root + sep)) throw new UnsafeKeyError("Key escapes storage root");
    if (full === this.root) throw new UnsafeKeyError("Key resolves to storage root");
    return full;
  }

  /** Content type / cache headers are derived from the extension by the dev storage server. */
  async put(key: string, body: Buffer | Uint8Array, _opts?: PutOptions): Promise<void> {
    void _opts;
    const full = this.pathFor(key);
    await mkdir(dirname(full), { recursive: true });
    const tmp = `${full}.${randomBytes(6).toString("hex")}.tmp`;
    await writeFile(tmp, body);
    await rename(tmp, full);
  }

  async get(key: string): Promise<Buffer | null> {
    const full = this.pathFor(key);
    try {
      return await readFile(full);
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }

  async deletePrefix(prefix: string): Promise<number> {
    if (!prefix.endsWith("/")) throw new UnsafeKeyError("Prefix must end with /");
    const dir = this.pathFor(prefix, { allowTrailingSlash: true });
    const count = await countFiles(dir);
    await rm(dir, { recursive: true, force: true });
    return count;
  }

  async stats(): Promise<{ objects: number; bytes: number } | null> {
    const acc = { objects: 0, bytes: 0 };
    await walk(this.root, acc);
    return acc;
  }
}

function isNotFound(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && (err as { code?: unknown }).code === "ENOENT";
}

async function countFiles(dir: string): Promise<number> {
  const acc = { objects: 0, bytes: 0 };
  await walk(dir, acc);
  return acc.objects;
}

async function walk(dir: string, acc: { objects: number; bytes: number }): Promise<void> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (isNotFound(err)) return;
    throw err;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) await walk(p, acc);
    else if (e.isFile()) {
      acc.objects += 1;
      acc.bytes += (await stat(p)).size;
    }
  }
}
