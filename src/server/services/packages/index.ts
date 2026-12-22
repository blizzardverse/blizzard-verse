import "server-only";
import { ObjectId } from "mongodb";
import { createHash } from "node:crypto";
import { env } from "@/config/env";
import { cols } from "@/server/db/collections";
import { logger } from "@/server/logger";
import type { GamePackageDoc } from "@/server/models/types";
import { IMMUTABLE_CACHE, storage } from "@/server/storage";
import { runLimited } from "@/server/storage/s3";
import { scanBuffer } from "./clamav";
import { recordSecurityEvent } from "@/server/security/detection";
import { classifyUploadErrors } from "@/server/services/security/upload-reasons";
import { PackageValidationError, validateZipBuffer, type ValidatedPackage, type ZipLimits } from "./zip";

export { PackageValidationError, validateZipBuffer, DEFAULT_ZIP_LIMITS, checkEntryPath } from "./zip";
export type { ZipLimits, ValidatedPackage, PackageFile } from "./zip";

export function zipLimitsFromEnv(): ZipLimits {
  const e = env();
  return {
    maxZipBytes: e.MAX_GAME_ZIP_BYTES,
    maxFiles: e.MAX_GAME_FILES,
    maxFileBytes: Math.min(e.MAX_GAME_UNZIPPED_BYTES, 64 * 1024 * 1024),
    maxTotalBytes: e.MAX_GAME_UNZIPPED_BYTES,
    maxRatio: 100,
  };
}

/**
 * Validate → (optional) malware scan → upload under games/<packageId>/ →
 * persist a GamePackage doc. Validation failures don't throw: they are stored
 * as a `rejected` package with `errors[]` so the admin UI can show them.
 * Storage failures throw (after cleaning up any partial upload).
 */
export async function processGameZip(zip: Buffer, opts: { uploadedBy: ObjectId | null; gameId: ObjectId | null }): Promise<GamePackageDoc> {
  const packageId = new ObjectId();
  const storagePrefix = `games/${packageId.toHexString()}/`;
  const base: GamePackageDoc = {
    _id: packageId,
    gameId: opts.gameId,
    version: "0.0.0",
    storagePrefix,
    entry: "index.html",
    fileCount: 0,
    totalBytes: 0,
    zipBytes: zip.length,
    sha256: createHash("sha256").update(zip).digest("hex"),
    status: "validating",
    scan: { status: "skipped", engine: null, detail: null },
    errors: [],
    manifest: null,
    uploadedBy: opts.uploadedBy,
    createdAt: new Date(),
  };
  const packages = await cols.gamePackages();

  let pkg: ValidatedPackage;
  try {
    pkg = await validateZipBuffer(zip, zipLimitsFromEnv());
  } catch (err) {
    if (!(err instanceof PackageValidationError)) throw err;
    const doc: GamePackageDoc = { ...base, status: "rejected", errors: err.errors };
    await packages.insertOne(doc);
    // Security hook (stream B): reason codes only, never file names.
    void recordSecurityEvent({ type: "upload.rejected", actorId: opts.uploadedBy, meta: { kind: "game_zip", ...classifyUploadErrors(err.errors), errorCount: err.errors.length } });
    return doc;
  }

  const clam = env().CLAMAV_ADDRESS;
  if (clam) {
    const scan = await scanBuffer(clam, zip);
    base.scan = { status: scan.status, engine: scan.engine, detail: scan.detail };
    if (scan.status !== "clean") {
      const reason = scan.status === "infected" ? `Malware detected: ${scan.detail}` : "The malware scanner could not scan this package; try again later.";
      const doc: GamePackageDoc = { ...base, status: "rejected", errors: [reason] };
      await packages.insertOne(doc);
      logger.warn("package_scan_rejected", { packageId: packageId.toHexString(), scan: scan.status });
      // Security hook (stream B): malware → high-severity alert; scanner failure is informational.
      void recordSecurityEvent({ type: "upload.rejected", severity: scan.status === "infected" ? "high" : "low", actorId: opts.uploadedBy, meta: { kind: "game_zip", reason: scan.status === "infected" ? "malware" : "scan_failed" } });
      return doc;
    }
  }

  const doc: GamePackageDoc = {
    ...base,
    version: pkg.manifest?.version ?? "1.0.0",
    entry: pkg.entry,
    fileCount: pkg.files.length,
    totalBytes: pkg.totalBytes,
    manifest: pkg.rawManifest,
  };
  await packages.insertOne(doc);

  const store = storage();
  try {
    await runLimited(pkg.files, 8, async (f) => {
      await store.put(`${storagePrefix}${f.path}`, f.bytes, { contentType: f.contentType, cacheControl: IMMUTABLE_CACHE });
    });
  } catch (err) {
    logger.error("package_upload_failed", { packageId: packageId.toHexString(), error: err instanceof Error ? err.message : "unknown" });
    await store.deletePrefix(storagePrefix).catch(() => 0);
    await packages.updateOne({ _id: packageId }, { $set: { status: "rejected", errors: ["Storage upload failed; please retry."] } });
    throw err;
  }

  await packages.updateOne({ _id: packageId }, { $set: { status: "ready" } });
  return { ...doc, status: "ready" };
}

/** Deletes a package's files and its document (used by cleanup jobs / admin). */
export async function deletePackage(packageId: ObjectId): Promise<number> {
  const packages = await cols.gamePackages();
  const doc = await packages.findOne({ _id: packageId });
  if (!doc) return 0;
  const removed = await storage().deletePrefix(doc.storagePrefix);
  await packages.deleteOne({ _id: packageId });
  return removed;
}
