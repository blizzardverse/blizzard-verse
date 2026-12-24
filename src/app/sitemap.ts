import type { MetadataRoute } from "next";
import { artUrl } from "@/content/art";
import { absoluteUrl, getCategories, getCollections, getGames, getPage } from "@/server/content";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [games, categories, collections, pages] = await Promise.all([getGames(), getCategories(), getCollections(), Promise.all(["about", "contact", "privacy-policy", "terms", "dmca"].map(getPage))]);
  const newest = games.map((g) => g.updatedAt).sort().at(-1);
  const at = (path: string, priority: number, lastModified = newest) => ({ url: absoluteUrl(path), lastModified, priority });
  return [
    at("/", 1), at("/games", 0.9), at("/categories", 0.6),
    ...games.filter((g) => !g.seo?.noindex).map((g) => ({ ...at(`/games/${g.slug}`, 0.8, g.updatedAt), images: [absoluteUrl(g.cover ?? artUrl(g, "og.jpg"))] })),
    ...categories.map((c) => at(`/categories/${c.slug}`, 0.7)), ...collections.map((c) => at(`/collections/${c.slug}`, 0.5)),
    ...pages.flatMap((p) => (p && !p.seo?.noindex ? [at(`/${p.slug}`, 0.3, p.updated)] : [])),
  ];
}
