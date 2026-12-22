import "server-only";
import { cache } from "react";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import type { StaticPageDTO } from "@/types/dto";
import { iso, toSeoDTO } from "@/server/services/shared/mappers";

export const getStaticPage = cache(async (slug: string): Promise<StaticPageDTO | null> => {
  if (typeof slug !== "string" || !/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const p = await (await cols.staticPages()).findOne({ slug, published: true }, { maxTimeMS: queryTimeout() });
  if (!p) return null;
  return { slug: p.slug, title: p.title, body: p.body, updatedAt: iso(p.updatedAt) ?? new Date(0).toISOString(), seo: toSeoDTO(p.seo) };
});

/** Published page slugs (for the sitemap). */
export async function listPublishedPageSlugs(): Promise<{ slug: string; updatedAt: string }[]> {
  const list = await (await cols.staticPages())
    .find({ published: true }, { projection: { slug: 1, updatedAt: 1, seo: 1 }, maxTimeMS: queryTimeout() })
    .limit(100)
    .toArray();
  return list.filter((p) => !p.seo?.noindex).map((p) => ({ slug: p.slug, updatedAt: iso(p.updatedAt) ?? new Date(0).toISOString() }));
}
