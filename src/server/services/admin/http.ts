import "server-only";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { env } from "@/config/env";
import { ApiError } from "@/server/http/errors";
import { readJson } from "@/server/http/handler";
import { enforce } from "@/server/security/rate-limit";
import type { AdminActor } from "./context";

/** JSON body as unknown (services validate with their own strict schemas). */
export function body(req: NextRequest, maxBytes = 256 * 1024): Promise<unknown> {
  return readJson(req, z.unknown(), maxBytes);
}

/** Optional JSON body for DELETE requests. */
export async function optionalBody(req: NextRequest): Promise<unknown> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (!len || !(req.headers.get("content-type") ?? "").startsWith("application/json")) return {};
  return body(req, 16 * 1024);
}

/** First value of each query param (never arrays/objects). */
export function query(req: NextRequest): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of req.nextUrl.searchParams) if (!(k in out)) out[k] = v.slice(0, 500);
  return out;
}

const MULTIPART_OVERHEAD = 64 * 1024;
const ZIP_TYPES = new Set(["application/zip", "application/x-zip-compressed", "application/x-zip", "application/octet-stream", ""]);

/**
 * Read one uploaded file from multipart/form-data. Checks Content-Length
 * before reading the body, applies the admin.upload rate rule, then
 * validates the File's size and declared type.
 */
export async function readUpload(
  req: NextRequest,
  ctx: AdminActor,
  kind: "zip" | "image",
): Promise<{ file: File; bytes: Buffer; form: FormData }> {
  const e = env();
  const max = kind === "zip" ? e.MAX_GAME_ZIP_BYTES : e.MAX_IMAGE_BYTES;
  const mb = Math.floor(max / 1024 / 1024);
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) throw new ApiError("unsupported_media_type", "Expected multipart/form-data.");
  const declared = Number(req.headers.get("content-length") ?? "NaN");
  if (!Number.isFinite(declared) || declared <= 0) throw new ApiError("bad_request", "Content-Length is required for uploads.");
  if (declared > max + MULTIPART_OVERHEAD) throw new ApiError("payload_too_large", `Files must be at most ${mb} MB.`);
  await enforce("admin.upload", ctx.user._id.toHexString());
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ApiError("bad_request", "The upload couldn't be read.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError("validation_failed", "Choose a file to upload.", { file: "Choose a file to upload." });
  if (file.size === 0) throw new ApiError("validation_failed", "The file is empty.", { file: "The file is empty." });
  if (file.size > max) throw new ApiError("payload_too_large", `Files must be at most ${mb} MB.`);
  if (kind === "zip") {
    if (!/\.zip$/i.test(file.name) || !ZIP_TYPES.has(file.type.toLowerCase())) throw new ApiError("unsupported_media_type", "Upload a .zip file.", { file: "Upload a .zip file." });
  } else if (!/^image\/(png|jpeg|webp|avif|gif)$/i.test(file.type) && file.type !== "") {
    throw new ApiError("unsupported_media_type", "Only PNG, JPEG, WebP, AVIF and GIF images are allowed.", { file: "Only PNG, JPEG, WebP, AVIF and GIF images are allowed." });
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  return { file, bytes, form };
}
