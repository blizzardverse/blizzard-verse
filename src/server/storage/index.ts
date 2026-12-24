import "server-only";
import { env } from "@/config/env";
import { ApiError } from "@/server/http/errors";
import { LocalStorageDriver } from "./local";
import { S3StorageDriver } from "./s3";
import type { StorageDriver } from "./types";
import { encodeKeyPath } from "./keys";

export type { StorageDriver, PutOptions } from "./types";
export { IMMUTABLE_CACHE, contentTypeFor, extensionOf, isSafeKey, assertSafeKey, UnsafeKeyError } from "./keys";

/**
 * Object storage. Key layout:
 *   games/<packageId>/<relative path>   immutable per package
 *   media/<yyyy>/<mm>/<random>.<ext>    uploaded images
 *
 * Public URLs: GAME_ORIGIN is the public base for the `games/` prefix and
 * MEDIA_PUBLIC_URL for the `media/` prefix (e.g. GAME_ORIGIN=https://play.example.com/games
 * when the bucket is served at https://play.example.com/).
 */
const g = globalThis as unknown as { __bvStorage?: StorageDriver };

/** STORAGE_DRIVER=none: there is nothing to read or to tidy up, and an upload says why it can't work. */
const noStorage: StorageDriver = {
  put: () => Promise.reject(new ApiError("conflict", "Uploads are switched off on this site (STORAGE_DRIVER=none).")),
  get: () => Promise.resolve(null),
  delete: () => Promise.resolve(),
  deletePrefix: () => Promise.resolve(0),
  stats: () => Promise.resolve(null),
};

export function storage(): StorageDriver {
  if (g.__bvStorage) return g.__bvStorage;
  const e = env();
  if (e.STORAGE_DRIVER === "s3") {
    if (!e.S3_ENDPOINT || !e.S3_BUCKET || !e.S3_ACCESS_KEY_ID || !e.S3_SECRET_ACCESS_KEY) throw new Error("S3 storage is not configured");
    g.__bvStorage = new S3StorageDriver({
      endpoint: e.S3_ENDPOINT,
      region: e.S3_REGION,
      bucket: e.S3_BUCKET,
      accessKeyId: e.S3_ACCESS_KEY_ID,
      secretAccessKey: e.S3_SECRET_ACCESS_KEY,
    });
  } else {
    g.__bvStorage = e.STORAGE_DRIVER === "none" ? noStorage : new LocalStorageDriver(e.STORAGE_LOCAL_DIR);
  }
  return g.__bvStorage;
}

/** Test hook: replace the driver (e.g. with a temp-dir LocalStorageDriver). */
export function setStorageDriverForTests(driver: StorageDriver | undefined): void {
  g.__bvStorage = driver;
}

function joinBase(base: string, rest: string): string {
  return `${base.replace(/\/+$/, "")}/${rest.replace(/^\/+/, "")}`;
}

/** `storagePrefix` is `games/<packageId>/`; `path` is relative inside the package. */
export function gameAssetUrl(storagePrefix: string, path: string): string {
  const prefix = storagePrefix.replace(/^games\//, "").replace(/\/?$/, "/");
  return joinBase(env().GAME_ORIGIN, encodeKeyPath(`${prefix}${path.replace(/^\/+/, "")}`));
}

/** `key` is `media/...`. */
export function mediaUrl(key: string): string {
  return joinBase(env().MEDIA_PUBLIC_URL, encodeKeyPath(key.replace(/^media\//, "")));
}

export { LocalStorageDriver, S3StorageDriver };
