import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { ApiError } from "@/server/http/errors";

/**
 * Shared id / slug / pagination validation. Every id that reaches a Mongo
 * filter must pass through `objectIdSchema` + `toObjectId` (never a raw client
 * value), which also rules out operator injection like `{ "$ne": null }`.
 */

const HEX24 = /^[a-f0-9]{24}$/i;

export const objectIdSchema = z.string().regex(HEX24, "Invalid id");

export const slugSchema = z
  .string()
  .min(1, "Required")
  .max(80, "Use at most 80 characters")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single dashes");

export function isObjectIdHex(value: unknown): value is string {
  return typeof value === "string" && HEX24.test(value);
}

/** Converts a validated hex id. Throws a 404-style ApiError for anything else. */
export function toObjectId(id: string): ObjectId {
  if (!isObjectIdHex(id)) throw new ApiError("not_found", "Not found.");
  return ObjectId.createFromHexString(id.toLowerCase());
}

/** Lenient variant for optional lookups: invalid → null. */
export function parseObjectId(id: unknown): ObjectId | null {
  return isObjectIdHex(id) ? ObjectId.createFromHexString(id.toLowerCase()) : null;
}

export const MAX_PAGE = 500;

export function paginationSchema(defaultSize = 24, maxSize = 100) {
  return z.object({
    page: z.coerce.number().int().min(1).max(MAX_PAGE).default(1),
    pageSize: z.coerce.number().int().min(1).max(maxSize).default(defaultSize),
  });
}

export function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}
