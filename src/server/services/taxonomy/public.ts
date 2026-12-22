import "server-only";
import { cache } from "react";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import type { CategoryDoc, CollectionDoc } from "@/server/models/types";
import type { CategoryDTO, CollectionDTO, TagDTO } from "@/types/dto";
import { getGameCardsByObjectIds, publishedGameFilter } from "@/server/services/games/public";
import { hex, safeAssetUrl, toSeoDTO } from "@/server/services/shared/mappers";

const SLUG = /^[a-z0-9-]{1,80}$/;

export function toCategoryDTO(c: CategoryDoc, gameCount: number): CategoryDTO {
  return {
    id: hex(c._id),
    slug: c.slug,
    name: c.name,
    description: c.description ?? "",
    icon: c.icon ?? null,
    artwork: safeAssetUrl(c.artwork),
    gameCount,
    seo: toSeoDTO(c.seo),
  };
}

/** Published game counts per category id (hex). */
export const getCategoryCounts = cache(async (): Promise<Map<string, number>> => {
  const rows = await (await cols.games())
    .aggregate<{ _id: CategoryDoc["_id"] | null; n: number }>(
      [{ $match: publishedGameFilter() }, { $group: { _id: "$categoryId", n: { $sum: 1 } } }, { $limit: 1000 }],
      { maxTimeMS: queryTimeout() },
    )
    .toArray();
  return new Map(rows.flatMap((r) => (r._id ? [[hex(r._id), r.n] as const] : [])));
});

export const listCategories = cache(async (opts: { withCounts?: boolean } = {}): Promise<CategoryDTO[]> => {
  const [cats, counts] = await Promise.all([
    (await cols.categories()).find({ visible: true }, { sort: { order: 1, name: 1 }, maxTimeMS: queryTimeout() }).limit(200).toArray(),
    opts.withCounts ? getCategoryCounts() : Promise.resolve(new Map<string, number>()),
  ]);
  return cats.map((c) => toCategoryDTO(c, counts.get(hex(c._id)) ?? 0));
});

export const getCategoryBySlug = cache(async (slug: string): Promise<CategoryDTO | null> => {
  if (typeof slug !== "string" || !SLUG.test(slug)) return null;
  const c = await (await cols.categories()).findOne({ slug, visible: true }, { maxTimeMS: queryTimeout() });
  if (!c) return null;
  const counts = await getCategoryCounts();
  return toCategoryDTO(c, counts.get(hex(c._id)) ?? 0);
});

export const getTagBySlug = cache(async (slug: string): Promise<TagDTO | null> => {
  if (typeof slug !== "string" || !SLUG.test(slug)) return null;
  const t = await (await cols.tags()).findOne({ slug, visible: true }, { projection: { _id: 1, slug: 1, name: 1 }, maxTimeMS: queryTimeout() });
  return t ? { id: hex(t._id), slug: t.slug, name: t.name } : null;
});

function collectionBase(c: CollectionDoc): Omit<CollectionDTO, "games"> {
  return {
    id: hex(c._id),
    slug: c.slug,
    name: c.name,
    description: c.description ?? "",
    artwork: safeAssetUrl(c.artwork),
    seo: toSeoDTO(c.seo),
  };
}

export const getCollectionBySlug = cache(async (slug: string): Promise<CollectionDTO | null> => {
  if (typeof slug !== "string" || !SLUG.test(slug)) return null;
  const c = await (await cols.collections()).findOne({ slug, visible: true }, { maxTimeMS: queryTimeout() });
  if (!c) return null;
  return { ...collectionBase(c), games: await getGameCardsByObjectIds(c.gameIds ?? [], 100) };
});

export const listCollections = cache(async (): Promise<Omit<CollectionDTO, "games">[]> => {
  const list = await (await cols.collections())
    .find({ visible: true }, { projection: { gameIds: 0 }, sort: { order: 1, name: 1 }, maxTimeMS: queryTimeout() })
    .limit(100)
    .toArray();
  return list.map(collectionBase);
});
