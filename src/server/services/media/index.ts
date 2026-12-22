import "server-only";
import { ObjectId } from "mongodb";
import sharp from "sharp";
import { env } from "@/config/env";
import { cols } from "@/server/db/collections";
import { ApiError } from "@/server/http/errors";
import type { MediaAssetDoc } from "@/server/models/types";
import { randomToken } from "@/server/security/crypto";
import { IMMUTABLE_CACHE, mediaUrl, storage } from "@/server/storage";
import { plainText } from "@/server/services/shared/text";
import { sniffImage, type ImageKind } from "@/server/services/packages/sniff";

const KIND_INFO: Record<ImageKind, { mime: string; ext: string }> = {
  png: { mime: "image/png", ext: "png" },
  jpeg: { mime: "image/jpeg", ext: "jpg" },
  webp: { mime: "image/webp", ext: "webp" },
  avif: { mime: "image/avif", ext: "avif" },
  gif: { mime: "image/gif", ext: "gif" },
};

const ACCEPTED_DECLARED = new Set(["image/png", "image/jpeg", "image/jpg", "image/pjpeg", "image/webp", "image/avif", "image/gif", "application/octet-stream", ""]);
const MAX_DIMENSION = 8000;

/**
 * Stores an uploaded image after verifying its real type from magic bytes
 * (png/jpeg/webp/avif/gif — SVG and everything else rejected), its size and
 * its dimensions. Still images are re-encoded, which strips EXIF/GPS metadata
 * and any trailing payload.
 */
export async function uploadImage(
  file: { bytes: Buffer; filename: string; declaredType: string },
  opts: { alt: string; uploadedBy: ObjectId | null },
): Promise<MediaAssetDoc> {
  const max = env().MAX_IMAGE_BYTES;
  if (file.bytes.length === 0) throw new ApiError("bad_request", "The file is empty.");
  if (file.bytes.length > max) throw new ApiError("payload_too_large", `Images must be at most ${Math.floor(max / 1024 / 1024)} MB.`);
  const declared = file.declaredType.toLowerCase().split(";")[0]?.trim() ?? "";
  if (declared.includes("svg") || /\.svgz?$/i.test(file.filename)) throw new ApiError("unsupported_media_type", "SVG uploads are not allowed.");
  if (!ACCEPTED_DECLARED.has(declared)) throw new ApiError("unsupported_media_type", "Only PNG, JPEG, WebP, AVIF and GIF images are allowed.");
  const kind = sniffImage(file.bytes);
  if (!kind) throw new ApiError("unsupported_media_type", "The file is not a PNG, JPEG, WebP, AVIF or GIF image.");

  let width: number;
  let height: number;
  let body: Buffer = file.bytes;
  try {
    const img = sharp(file.bytes, { limitInputPixels: MAX_DIMENSION * MAX_DIMENSION, animated: kind === "gif" || kind === "webp" });
    const meta = await img.metadata();
    width = meta.width ?? 0;
    height = meta.pageHeight ?? meta.height ?? 0;
    const pages = meta.pages ?? 1;
    if (kind !== "gif" && pages <= 1) {
      const rotated = sharp(file.bytes, { limitInputPixels: MAX_DIMENSION * MAX_DIMENSION }).rotate();
      body =
        kind === "png" ? await rotated.png().toBuffer()
        : kind === "jpeg" ? await rotated.jpeg({ quality: 90, mozjpeg: true }).toBuffer()
        : kind === "webp" ? await rotated.webp({ quality: 90 }).toBuffer()
        : await rotated.avif({ quality: 70 }).toBuffer();
      const after = await sharp(body).metadata();
      width = after.width ?? width;
      height = after.height ?? height;
    }
  } catch {
    throw new ApiError("unsupported_media_type", "The image could not be read.");
  }
  if (width < 1 || height < 1 || width > MAX_DIMENSION || height > MAX_DIMENSION) {
    throw new ApiError("validation_failed", `Images must be between 1 and ${MAX_DIMENSION} pixels on each side.`);
  }

  const info = KIND_INFO[kind];
  const now = new Date();
  const key = `media/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomToken(12)}.${info.ext}`;
  await storage().put(key, body, { contentType: info.mime, cacheControl: IMMUTABLE_CACHE });

  const doc: MediaAssetDoc = {
    _id: new ObjectId(),
    key,
    url: mediaUrl(key),
    contentType: info.mime,
    bytes: body.length,
    width,
    height,
    alt: plainText(opts.alt, 200),
    uploadedBy: opts.uploadedBy,
    createdAt: now,
  };
  try {
    await (await cols.media()).insertOne(doc);
  } catch (err) {
    await storage().delete(key).catch(() => undefined);
    throw err;
  }
  return doc;
}
