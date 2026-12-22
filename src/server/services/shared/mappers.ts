import "server-only";
import type { ObjectId } from "mongodb";
import type { SeoFields } from "@/server/models/types";
import type { SeoDTO } from "@/types/dto";

export function iso(d: Date | null | undefined): string | null {
  return d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
}

export function hex(id: ObjectId): string {
  return id.toHexString();
}

/** Only absolute http(s) URLs or root-relative paths may reach the client as asset URLs. */
export function safeAssetUrl(v: string | null | undefined): string | null {
  if (!v) return null;
  if (v.startsWith("/") && !v.startsWith("//")) return v;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function toSeoDTO(seo: SeoFields | null | undefined): SeoDTO {
  return {
    title: seo?.title ?? null,
    description: seo?.description ?? null,
    canonicalUrl: safeAssetUrl(seo?.canonicalUrl),
    ogImage: safeAssetUrl(seo?.ogImage),
    noindex: seo?.noindex === true,
  };
}

/** YYYY-MM-DD (UTC). */
export function utcDay(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}
