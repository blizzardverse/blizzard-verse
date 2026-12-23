import "server-only";
import { z } from "zod";
import { assertAllowedEmbedUrl, isSafeHref, safeServerFetch, UnsafeUrlError } from "@/server/security/url-safety";
import { objectIdSchema, slugSchema } from "@/server/services/shared/ids";

/**
 * Shared admin input schema for creating/editing games. Strict objects only
 * (unknown keys rejected). Ids stay hex strings here; the admin service
 * converts them with toObjectId. Embed/hosted URLs are additionally checked
 * against the settings allowlist by the caller (assertAllowedEmbedUrl).
 */
const trimmed = (max: number) => z.string().trim().max(max);
const assetUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((v) => v.startsWith("/") ? !v.startsWith("//") : /^https?:\/\//.test(v), "Use an uploaded image URL")
  .nullable();

export const seoInputSchema = z.strictObject({
  title: trimmed(70).nullable().optional(),
  description: trimmed(170).nullable().optional(),
  canonicalUrl: z.string().trim().max(2048).refine((v) => isSafeHref(v) && !v.startsWith("/"), "Use an https:// URL").nullable().optional(),
  ogImage: assetUrl.optional(),
  noindex: z.boolean().optional(),
});

export const scoringInputSchema = z.strictObject({
  enabled: z.boolean(),
  maxScore: z.number().int().min(1).max(1_000_000_000),
  maxScorePerSecond: z.number().min(0.001).max(10_000_000),
  minDurationMs: z.number().int().min(0).max(24 * 3600 * 1000),
  lowerIsBetter: z.boolean(),
  replay: z.enum(["none", "2048-v1"]),
});

export const gameInputSchema = z
  .strictObject({
    slug: slugSchema,
    title: trimmed(80).min(1, "Required"),
    shortDescription: trimmed(160).min(1, "Required"),
    description: trimmed(10_000),
    instructions: trimmed(5_000),
    controls: z.array(z.strictObject({ input: trimmed(60).min(1), action: trimmed(120).min(1) })).max(20),
    categoryId: objectIdSchema.nullable(),
    tagIds: z.array(objectIdSchema).max(30),
    devices: z.array(z.enum(["desktop", "mobile", "tablet"])).min(1, "Pick at least one device").max(3),
    orientation: z.enum(["any", "portrait", "landscape"]),
    aspectRatio: z.string().regex(/^\d{1,2}:\d{1,2}$/, "Use a ratio like 16:9"),
    minViewport: z.strictObject({ width: z.number().int().min(200).max(4000), height: z.number().int().min(200).max(4000) }),
    capabilities: z.strictObject({ restart: z.boolean(), mute: z.boolean(), save: z.boolean() }),
    scoring: scoringInputSchema,
    achievements: z
      .array(z.strictObject({ id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/), name: trimmed(60).min(1), description: trimmed(200) }))
      .max(50)
      .refine((list) => new Set(list.map((a) => a.id)).size === list.length, "Achievement ids must be unique"),
    source: z.strictObject({
      type: z.enum(["package", "embed", "hosted", "built-in"]),
      packageId: objectIdSchema.nullable().optional(),
      url: z.string().trim().max(2048).nullable().optional(),
    }),
    images: z.strictObject({ thumbnail: assetUrl.optional(), banner: assetUrl.optional(), icon: assetUrl.optional() }),
    flags: z.strictObject({ featured: z.boolean(), trending: z.boolean(), popular: z.boolean(), editorsPick: z.boolean() }),
    editorialPriority: z.number().int().min(-1000).max(1000),
    seo: seoInputSchema,
  })
  .superRefine((g, ctx) => {
    if (g.source.type !== "package" && g.source.type !== "built-in") {
      const url = g.source.url ?? "";
      let ok = false;
      try {
        ok = new URL(url).protocol === "https:";
      } catch {
        ok = false;
      }
      if (!ok) ctx.addIssue({ code: "custom", path: ["source", "url"], message: "Enter an https:// URL" });
    }
    if (g.scoring.enabled && g.scoring.replay === "2048-v1" && g.scoring.lowerIsBetter) {
      ctx.addIssue({ code: "custom", path: ["scoring", "lowerIsBetter"], message: "2048 replay scoring is higher-is-better" });
    }
  });

export type GameInput = z.infer<typeof gameInputSchema>;

export interface UrlCheckResult {
  ok: boolean;
  status: number | null;
  contentType: string | null;
  finalUrl: string | null;
  message: string;
}

/**
 * Admin "check URL" for embed/hosted games: allowlist + SSRF-safe fetch
 * (public DNS only, every redirect re-validated, timeout, size cap).
 */
export async function checkGameUrl(url: string, allowlist: readonly string[]): Promise<UrlCheckResult> {
  try {
    assertAllowedEmbedUrl(url, allowlist);
    let res = await safeServerFetch(url, { allowlist, method: "HEAD", timeoutMs: 5000 });
    if (res.status === 405 || res.status === 501) res = await safeServerFetch(url, { allowlist, method: "GET", timeoutMs: 5000, maxBytes: 512 * 1024 });
    const ok = res.status >= 200 && res.status < 300;
    const html = /text\/html|application\/xhtml/i.test(res.contentType);
    return {
      ok: ok && html,
      status: res.status,
      contentType: res.contentType || null,
      finalUrl: res.finalUrl,
      message: !ok ? `The URL answered with HTTP ${res.status}.` : html ? "Reachable." : `Reachable, but it serves ${res.contentType || "an unknown type"} instead of an HTML page.`,
    };
  } catch (err) {
    const message = err instanceof UnsafeUrlError ? err.message : err instanceof Error && err.name === "AbortError" ? "The URL timed out." : "The URL could not be reached.";
    return { ok: false, status: null, contentType: null, finalUrl: null, message };
  }
}
