/**
 * Magic-byte sniffing. A file is accepted only if its bytes match what its
 * extension claims, so e.g. an HTML file renamed to .png is rejected.
 */

function startsWith(buf: Uint8Array, sig: readonly number[], offset = 0): boolean {
  if (buf.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i++) if (buf[offset + i] !== sig[i]) return false;
  return true;
}

function ascii(buf: Uint8Array, offset: number, text: string): boolean {
  return startsWith(buf, Array.from(text, (c) => c.charCodeAt(0)), offset);
}

export const isPng = (b: Uint8Array) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const isJpeg = (b: Uint8Array) => startsWith(b, [0xff, 0xd8, 0xff]);
export const isGif = (b: Uint8Array) => ascii(b, 0, "GIF87a") || ascii(b, 0, "GIF89a");
export const isWebp = (b: Uint8Array) => ascii(b, 0, "RIFF") && ascii(b, 8, "WEBP");
export const isAvif = (b: Uint8Array) => ascii(b, 4, "ftyp") && (ascii(b, 8, "avif") || ascii(b, 8, "avis"));
export const isWasm = (b: Uint8Array) => startsWith(b, [0x00, 0x61, 0x73, 0x6d]);
export const isOgg = (b: Uint8Array) => ascii(b, 0, "OggS");
export const isWav = (b: Uint8Array) => ascii(b, 0, "RIFF") && ascii(b, 8, "WAVE");
export const isMp4Audio = (b: Uint8Array) => ascii(b, 4, "ftyp");
export const isMp3 = (b: Uint8Array) => ascii(b, 0, "ID3") || (b.length >= 2 && b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0);
export const isWoff = (b: Uint8Array) => ascii(b, 0, "wOFF");
export const isWoff2 = (b: Uint8Array) => ascii(b, 0, "wOF2");
export const isTtf = (b: Uint8Array) => startsWith(b, [0x00, 0x01, 0x00, 0x00]) || ascii(b, 0, "true") || ascii(b, 0, "OTTO");
export const isIco = (b: Uint8Array) => startsWith(b, [0x00, 0x00, 0x01, 0x00]) || isPng(b);

const BINARY_CHECKS: ReadonlyMap<string, (b: Uint8Array) => boolean> = new Map([
  ["png", isPng],
  ["jpg", isJpeg],
  ["jpeg", isJpeg],
  ["gif", isGif],
  ["webp", isWebp],
  ["wasm", isWasm],
  ["mp3", isMp3],
  ["ogg", isOgg],
  ["wav", isWav],
  ["m4a", isMp4Audio],
  ["woff", isWoff],
  ["woff2", isWoff2],
  ["ttf", isTtf],
  ["ico", isIco],
]);

export const TEXT_EXTENSIONS = new Set(["html", "js", "mjs", "css", "json", "svg", "txt", "xml", "map"]);

export const PACKAGE_EXTENSIONS = new Set([...TEXT_EXTENSIONS, ...BINARY_CHECKS.keys()]);

/** Returns null when OK, otherwise a short reason. */
export function sniffMismatch(ext: string, bytes: Uint8Array): string | null {
  const check = BINARY_CHECKS.get(ext);
  if (check) return check(bytes) ? null : `content does not look like a .${ext} file`;
  if (TEXT_EXTENSIONS.has(ext)) {
    if (bytes.includes(0)) return "text file contains binary data";
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return "text file is not valid UTF-8";
    }
    return null;
  }
  return `.${ext} files are not allowed`;
}

export type ImageKind = "png" | "jpeg" | "webp" | "avif" | "gif";

export function sniffImage(bytes: Uint8Array): ImageKind | null {
  if (isPng(bytes)) return "png";
  if (isJpeg(bytes)) return "jpeg";
  if (isWebp(bytes)) return "webp";
  if (isAvif(bytes)) return "avif";
  if (isGif(bytes)) return "gif";
  return null;
}
