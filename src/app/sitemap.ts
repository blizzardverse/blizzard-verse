import type { MetadataRoute } from "next";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { publishedGameFilter } from "@/server/services/games/public";
import { listPublishedPageSlugs } from "@/server/services/pages/public";
import { absoluteUrl } from "@/components/public/seo";

// Built from live data on request, not at build time.
export const dynamic = "force-dynamic";

const MAX_URLS = 45_000;

async function publishedGames() {
  return (await cols.games())
    .find({ $and: [publishedGameFilter(), { "seo.noindex": { $ne: true } }] }, { projection: { _id: 0, slug: 1, updatedAt: 1 } })
    .sort({ updatedAt: -1 })
    .limit(MAX_URLS)
    .maxTimeMS(queryTimeout())
    .toArray();
}

async function visible(kind: "categories" | "collections") {
  const col = kind === "categories" ? await cols.categories() : await cols.collections();
  return col
    .find({ visible: true, "seo.noindex": { $ne: true } }, { projection: { _id: 0, slug: 1, updatedAt: 1 } })
    .limit(1000)
    .maxTimeMS(queryTimeout())
    .toArray();
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [games, categories, collections, pages] = await Promise.all([publishedGames(), visible("categories"), visible("collections"), listPublishedPageSlugs()]);
  const latest = games[0]?.updatedAt ?? new Date();
  const entries: MetadataRoute.Sitemap = [
    { url: absoluteUrl("/"), lastModified: latest, changeFrequency: "daily", priority: 1 },
    { url: absoluteUrl("/games"), lastModified: latest, changeFrequency: "daily", priority: 0.9 },
    { url: absoluteUrl("/categories"), changeFrequency: "weekly", priority: 0.6 },
    ...games.map((g) => ({ url: absoluteUrl(`/games/${g.slug}`), lastModified: g.updatedAt, changeFrequency: "weekly" as const, priority: 0.8 })),
    ...categories.map((c) => ({ url: absoluteUrl(`/categories/${c.slug}`), lastModified: c.updatedAt, changeFrequency: "weekly" as const, priority: 0.7 })),
    ...collections.map((c) => ({ url: absoluteUrl(`/collections/${c.slug}`), lastModified: c.updatedAt, changeFrequency: "weekly" as const, priority: 0.6 })),
    ...pages.map((p) => ({ url: absoluteUrl(`/${p.slug}`), lastModified: new Date(p.updatedAt), changeFrequency: "monthly" as const, priority: 0.3 })),
  ];
  return entries.slice(0, 50_000);
}
