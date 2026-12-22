import "server-only";
import { z } from "zod";
import { ApiError } from "@/server/http/errors";
import { slugSchema } from "./ids";

/** Cache policy for anonymous, cookie-free public GET responses. */
export const PUBLIC_CACHE = { "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300" } as const;
export const NO_STORE = { "Cache-Control": "private, no-store" } as const;

/** Validates a [slug] route param; anything invalid is simply "not found". */
export function routeSlug(params: { slug?: string }): string {
  const res = slugSchema.safeParse(params.slug);
  if (!res.success) throw new ApiError("not_found", "Not found.");
  return res.data;
}

export const boolFlag = z.enum(["1", "0", "true", "false"]).optional().transform((v) => v === "1" || v === "true");
