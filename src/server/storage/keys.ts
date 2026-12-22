/**
 * Storage key rules shared by every driver and by the dev storage server.
 * Keys are `/`-separated relative paths. A safe key has no empty, "." or ".."
 * segments, no backslashes, no control characters and no characters that are
 * reserved on common filesystems, so it can never escape the storage root.
 */

const BAD_CHARS = /[\u0000-\u001f\u007f\\:*?"<>|]/;

export class UnsafeKeyError extends Error {}

export function isSafeKey(key: string, opts: { allowTrailingSlash?: boolean } = {}): boolean {
  if (typeof key !== "string" || key.length === 0 || key.length > 1024) return false;
  if (key.startsWith("/") || BAD_CHARS.test(key)) return false;
  const body = opts.allowTrailingSlash && key.endsWith("/") ? key.slice(0, -1) : key;
  if (!body) return false;
  for (const seg of body.split("/")) {
    if (!seg || seg === "." || seg === ".." || seg.length > 255) return false;
    if (seg.trim() !== seg) return false;
  }
  return true;
}

export function assertSafeKey(key: string, opts: { allowTrailingSlash?: boolean } = {}): void {
  if (!isSafeKey(key, opts)) throw new UnsafeKeyError("Unsafe storage key");
}

/** Percent-encode each segment for use in a URL path. */
export function encodeKeyPath(key: string): string {
  return key.split("/").map(encodeURIComponent).join("/");
}

export const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";

const CONTENT_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json; charset=utf-8",
  map: "application/json; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  xml: "application/xml; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif",
  ico: "image/x-icon",
  wasm: "application/wasm",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
};

export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function contentTypeFor(path: string): string {
  return CONTENT_TYPES[extensionOf(path)] ?? "application/octet-stream";
}
