import "server-only";
import { cache } from "react";
import type { Document, Filter, ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import type { GameDoc } from "@/server/models/types";
import type { DailyChallengeDTO, DeviceDTO, GameCardDTO, GameDetailDTO, GameFilter, GameSort, Paginated, SearchSuggestionDTO } from "@/types/dto";
import { getSiteSettings } from "@/server/services/settings";
import { clampInt, isObjectIdHex, parseObjectId } from "@/server/services/shared/ids";
import { escapeRegex } from "@/server/services/shared/text";
import { hex, safeAssetUrl, utcDay } from "@/server/services/shared/mappers";
import { CARD_PROJECTION, categoryMapFrom, toGameCard, toGameDetail, type CategoryMap, type GameCardSource, NEW_GAME_DAYS } from "./mappers";

export { toGameCard, toGameDetail } from "./mappers";

export const GAME_SORTS = ["popular", "newest", "title", "editorial", "rating"] as const satisfies readonly GameSort[];
export const GAME_FILTERS = ["featured", "trending", "new"] as const satisfies readonly GameFilter[];
export const MAX_PAGE_SIZE = 48;
export const MAX_QUERY_LENGTH = 60;

/** Public visibility rule: published, or scheduled with publishAt in the past (before the job flips it). */
export function publishedGameFilter(now: Date = new Date()): Filter<GameDoc> {
  return { $or: [{ status: "published" }, { status: "scheduled", publishAt: { $lte: now } }] };
}

function and(...parts: Filter<GameDoc>[]): Filter<GameDoc> {
  const list = parts.filter((p) => Object.keys(p).length > 0);
  return list.length === 1 ? (list[0] as Filter<GameDoc>) : { $and: list };
}

/** Visible categories as a slug/name map, deduplicated per request. */
export const getCategoryMap = cache(async (): Promise<CategoryMap> => {
  const list = await (await cols.categories())
    .find({ visible: true }, { projection: { _id: 1, slug: 1, name: 1 }, maxTimeMS: queryTimeout() })
    .limit(500)
    .toArray();
  return categoryMapFrom(list);
});

const SORT_STAGES: Record<GameSort, Document> = {
  popular: { "stats.plays": -1, publishedAt: -1, _id: -1 },
  newest: { publishedAt: -1, _id: -1 },
  title: { title: 1, _id: 1 },
  editorial: { editorialPriority: -1, "stats.plays": -1, _id: -1 },
  rating: { _ratingAvg: -1, "stats.ratingCount": -1, "stats.plays": -1, _id: -1 },
};

const RATING_AVG_STAGE = {
  $addFields: {
    _ratingAvg: { $cond: [{ $gt: ["$stats.ratingCount", 0] }, { $divide: ["$stats.ratingSum", "$stats.ratingCount"] }, 0] },
  },
};

export interface ListGamesQuery {
  q?: string;
  category?: string;
  tag?: string;
  sort?: GameSort;
  filter?: GameFilter;
  device?: DeviceDTO;
  page?: number;
  pageSize?: number;
}

/** Case-insensitive substring match on the denormalized search text or title (no $text). */
export function searchFilter(q: string): Filter<GameDoc> {
  const words = q.trim().toLowerCase().slice(0, MAX_QUERY_LENGTH).split(/\s+/).filter(Boolean).slice(0, 6);
  if (words.length === 0) return {};
  return {
    $and: words.map((w) => {
      const re = new RegExp(escapeRegex(w), "i");
      return { $or: [{ searchText: re }, { title: re }] };
    }),
  };
}

export async function listGames(q: ListGamesQuery): Promise<Paginated<GameCardDTO>> {
  const page = clampInt(q.page, 1, 500, 1);
  const pageSize = clampInt(q.pageSize, 1, MAX_PAGE_SIZE, 24);
  const now = new Date();
  const empty: Paginated<GameCardDTO> = { items: [], page, pageSize, total: 0, totalPages: 0 };

  const parts: Filter<GameDoc>[] = [publishedGameFilter(now)];
  if (q.q) parts.push(searchFilter(q.q));
  if (q.category) {
    const cat = await (await cols.categories()).findOne({ slug: String(q.category), visible: true }, { projection: { _id: 1 }, maxTimeMS: queryTimeout() });
    if (!cat) return empty;
    parts.push({ categoryId: cat._id });
  }
  if (q.tag) {
    const tag = await (await cols.tags()).findOne({ slug: String(q.tag), visible: true }, { projection: { _id: 1 }, maxTimeMS: queryTimeout() });
    if (!tag) return empty;
    parts.push({ tagIds: tag._id });
  }
  if (q.filter === "featured") parts.push({ "flags.featured": true });
  else if (q.filter === "trending") parts.push({ "flags.trending": true });
  else if (q.filter === "new") parts.push({ publishedAt: { $gte: new Date(now.getTime() - NEW_GAME_DAYS * 86400_000) } });
  if (q.device === "desktop" || q.device === "mobile" || q.device === "tablet") parts.push({ devices: q.device });

  const sort = q.sort && q.sort in SORT_STAGES ? q.sort : "popular";
  const pipeline: Document[] = [{ $match: and(...parts) }];
  if (sort === "rating") pipeline.push(RATING_AVG_STAGE);
  pipeline.push({ $sort: SORT_STAGES[sort] });
  pipeline.push({
    $facet: {
      items: [{ $skip: (page - 1) * pageSize }, { $limit: pageSize }, { $project: CARD_PROJECTION }],
      total: [{ $count: "n" }],
    },
  });

  const [res, categoryMap] = await Promise.all([
    (await cols.games()).aggregate<{ items: GameCardSource[]; total: { n: number }[] }>(pipeline, { maxTimeMS: queryTimeout() }).next(),
    getCategoryMap(),
  ]);
  const total = res?.total[0]?.n ?? 0;
  return {
    items: (res?.items ?? []).map((g) => toGameCard(g, categoryMap, now)),
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
  };
}

async function detailFor(game: GameDoc): Promise<GameDetailDTO> {
  const [categoryMap, tags, pkg, settings] = await Promise.all([
    getCategoryMap(),
    game.tagIds?.length
      ? (await cols.tags()).find({ _id: { $in: game.tagIds.slice(0, 50) }, visible: true }, { projection: { _id: 1, slug: 1, name: 1 }, maxTimeMS: queryTimeout() }).toArray()
      : Promise.resolve([]),
    game.source.type === "package" && game.source.packageId
      ? (await cols.gamePackages()).findOne({ _id: game.source.packageId, status: "ready" }, { maxTimeMS: queryTimeout() })
      : Promise.resolve(null),
    getSiteSettings(),
  ]);
  return toGameDetail(game, { categoryMap, tags, pkg, embedAllowlist: settings.embedAllowlist });
}

/** Published game by slug, deduplicated per request (page + generateMetadata). */
export const getGameBySlug = cache(async (slug: string): Promise<GameDetailDTO | null> => {
  if (typeof slug !== "string" || !/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const game = await (await cols.games()).findOne(and({ slug }, publishedGameFilter()), { maxTimeMS: queryTimeout() });
  return game ? detailFor(game) : null;
});

/** Internal: the published GameDoc (for score/review services that need raw config). */
export async function findPublishedGameDoc(slug: string): Promise<GameDoc | null> {
  if (typeof slug !== "string" || !/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  return (await cols.games()).findOne(and({ slug }, publishedGameFilter()), { maxTimeMS: queryTimeout() });
}

export async function getGameDetailsByObjectIds(ids: ObjectId[], max = 10): Promise<GameDetailDTO[]> {
  const list = ids.slice(0, max);
  if (list.length === 0) return [];
  const docs = await (await cols.games()).find(and({ _id: { $in: list } }, publishedGameFilter()), { maxTimeMS: queryTimeout() }).toArray();
  const byId = new Map(docs.map((d) => [hex(d._id), d]));
  const ordered = list.flatMap((id) => {
    const d = byId.get(hex(id));
    return d ? [d] : [];
  });
  return Promise.all(ordered.map(detailFor));
}

/** Published cards for ObjectIds, preserving the given order. */
export async function getGameCardsByObjectIds(ids: ObjectId[], max = 60, excludeId?: ObjectId): Promise<GameCardDTO[]> {
  const seen = new Set<string>();
  const list = ids.filter((id) => {
    const k = hex(id);
    if (seen.has(k) || (excludeId && excludeId.equals(id))) return false;
    seen.add(k);
    return true;
  }).slice(0, max);
  if (list.length === 0) return [];
  const [docs, categoryMap] = await Promise.all([
    (await cols.games()).find(and({ _id: { $in: list } }, publishedGameFilter()), { projection: CARD_PROJECTION, maxTimeMS: queryTimeout() }).toArray(),
    getCategoryMap(),
  ]);
  const byId = new Map(docs.map((d) => [hex(d._id), d]));
  return list.flatMap((id) => {
    const d = byId.get(hex(id));
    return d ? [toGameCard(d, categoryMap)] : [];
  });
}

/** Favorites / recently played hydration. Invalid ids are ignored. */
export async function getGamesByIds(ids: string[]): Promise<GameCardDTO[]> {
  const parsed = ids.slice(0, 60).flatMap((id) => {
    const o = isObjectIdHex(id) ? parseObjectId(id) : null;
    return o ? [o] : [];
  });
  return getGameCardsByObjectIds(parsed, 60);
}

/** Run a bounded card query. `sort` and `match` are built server-side only. */
export async function queryCards(match: Filter<GameDoc>, sort: Document, limit: number, opts: { ratingAvg?: boolean; extraStages?: Document[] } = {}): Promise<GameCardDTO[]> {
  const pipeline: Document[] = [{ $match: and(match, publishedGameFilter()) }];
  if (opts.ratingAvg) pipeline.push(RATING_AVG_STAGE);
  if (opts.extraStages) pipeline.push(...opts.extraStages);
  pipeline.push({ $sort: sort }, { $limit: clampInt(limit, 1, 100, 12) }, { $project: CARD_PROJECTION });
  const [docs, categoryMap] = await Promise.all([
    (await cols.games()).aggregate<GameCardSource>(pipeline, { maxTimeMS: queryTimeout() }).toArray(),
    getCategoryMap(),
  ]);
  return docs.map((d) => toGameCard(d, categoryMap));
}

export async function getRelatedGames(gameId: string, limit = 8): Promise<GameCardDTO[]> {
  const id = parseObjectId(gameId);
  if (!id) return [];
  const game = await (await cols.games()).findOne({ _id: id }, { projection: { categoryId: 1, tagIds: 1 }, maxTimeMS: queryTimeout() });
  if (!game) return [];
  const tagIds = (game.tagIds ?? []).slice(0, 30);
  const or: Filter<GameDoc>[] = [];
  if (game.categoryId) or.push({ categoryId: game.categoryId });
  if (tagIds.length) or.push({ tagIds: { $in: tagIds } });
  if (or.length === 0) return [];
  return queryCards({ _id: { $ne: id }, $or: or }, { _relevance: -1, "stats.plays": -1, _id: -1 }, clampInt(limit, 1, 24, 8), {
    extraStages: [
      {
        $addFields: {
          _relevance: {
            $add: [
              { $size: { $setIntersection: [{ $ifNull: ["$tagIds", []] }, tagIds] } },
              { $cond: [{ $eq: ["$categoryId", game.categoryId ?? null] }, 2, 0] },
            ],
          },
        },
      },
    ],
  });
}

export async function getGamesFromSameCollections(
  gameId: string,
  limit = 8,
): Promise<{ collection: { slug: string; name: string }; games: GameCardDTO[] }[]> {
  const id = parseObjectId(gameId);
  if (!id) return [];
  const collections = await (await cols.collections())
    .find({ visible: true, gameIds: id }, { projection: { slug: 1, name: 1, gameIds: 1 }, sort: { order: 1 }, maxTimeMS: queryTimeout() })
    .limit(3)
    .toArray();
  const out = await Promise.all(
    collections.map(async (c) => ({
      collection: { slug: c.slug, name: c.name },
      games: await getGameCardsByObjectIds(c.gameIds, clampInt(limit, 1, 24, 8), id),
    })),
  );
  return out.filter((c) => c.games.length > 0);
}

export async function searchSuggestions(q: string): Promise<SearchSuggestionDTO> {
  const term = q.trim().slice(0, MAX_QUERY_LENGTH);
  if (!term) return { games: [], categories: [] };
  const re = new RegExp(escapeRegex(term), "i");
  const [games, categories, categoryMap] = await Promise.all([
    (await cols.games())
      .find(and(searchFilter(term), publishedGameFilter()), { projection: { slug: 1, title: 1, images: 1, categoryId: 1 }, sort: { "stats.plays": -1, _id: -1 }, maxTimeMS: queryTimeout() })
      .limit(6)
      .toArray(),
    (await cols.categories()).find({ visible: true, name: re }, { projection: { slug: 1, name: 1 }, sort: { order: 1 }, maxTimeMS: queryTimeout() }).limit(4).toArray(),
    getCategoryMap(),
  ]);
  return {
    games: games.map((g) => ({
      slug: g.slug,
      title: g.title,
      thumbnail: safeAssetUrl(g.images?.thumbnail),
      category: g.categoryId ? (categoryMap.get(hex(g.categoryId))?.name ?? null) : null,
    })),
    categories: categories.map((c) => ({ slug: c.slug, name: c.name })),
  };
}

function dayHash(day: string): number {
  let h = 2166136261;
  for (let i = 0; i < day.length; i++) {
    h ^= day.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function niceRound(n: number): number {
  if (n <= 10) return Math.max(1, Math.round(n));
  const mag = 10 ** Math.floor(Math.log10(n));
  const step = mag >= 10 ? mag / 2 : mag;
  return Math.round(n / step) * step;
}

/**
 * Deterministic daily pick among published, scoring-enabled games. The target
 * is the median of recent accepted scores (rounded), or null when the game
 * has no leaderboard history yet.
 */
export const getDailyChallenge = cache(async (date: Date = new Date()): Promise<DailyChallengeDTO | null> => {
  const day = utcDay(date);
  const candidates = await (await cols.games())
    .find(and({ "scoring.enabled": true }, publishedGameFilter(date)), { projection: { _id: 1 }, sort: { _id: 1 }, maxTimeMS: queryTimeout() })
    .limit(500)
    .toArray();
  if (candidates.length === 0) return null;
  const pick = candidates[dayHash(day) % candidates.length];
  if (!pick) return null;
  const game = await (await cols.games()).findOne({ _id: pick._id }, { maxTimeMS: queryTimeout() });
  if (!game) return null;
  const categoryMap = await getCategoryMap();
  const lower = game.scoring.lowerIsBetter;
  const recent = await (await cols.leaderboard())
    .find({ gameId: game._id, status: "accepted" }, { projection: { score: 1 }, sort: { createdAt: -1 }, maxTimeMS: queryTimeout() })
    .limit(200)
    .toArray();
  let targetScore: number | null = null;
  if (recent.length >= 3) {
    const sorted = recent.map((r) => r.score).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    targetScore = niceRound(median);
  }
  const fmt = (n: number) => n.toLocaleString("en-US");
  const goal =
    targetScore === null
      ? `Set a score in ${game.title} today`
      : lower
        ? `Finish ${game.title} with ${fmt(targetScore)} or less`
        : `Score ${fmt(targetScore)} points in ${game.title}`;
  return { date: day, game: toGameCard(game, categoryMap, date), goal, targetScore };
});
