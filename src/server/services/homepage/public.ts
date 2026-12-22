import "server-only";
import { randomUUID } from "node:crypto";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import type { HomepageConfigDoc, HomepageSection } from "@/server/models/types";
import { isSafeHref } from "@/server/security/url-safety";
import type { GameCardDTO, HomeSectionDTO } from "@/types/dto";
import { AD_SLOT_KEYS, getAdSlots } from "@/server/services/ads/public";
import { getGameCardsByObjectIds, getGameDetailsByObjectIds, queryCards } from "@/server/services/games/public";
import { listCategories } from "@/server/services/taxonomy/public";
import { activeBannerFilter, toBannerDTO } from "@/server/services/settings";
import { clampInt, parseObjectId } from "@/server/services/shared/ids";

/** Used when no homepage config has been published yet. */
export function defaultSections(): HomepageSection[] {
  const s = (type: HomepageSection["type"], title: string, limit: number, extra: Partial<HomepageSection> = {}): HomepageSection => ({
    id: randomUUID(),
    type,
    title,
    subtitle: null,
    visible: true,
    limit,
    display: "row",
    ...extra,
  });
  return [
    s("hero", "Featured", 3),
    s("trending", "Trending now", 12, { ctaLabel: "See all", ctaHref: "/games?filter=trending" }),
    s("recently_added", "New games", 12, { ctaLabel: "See all", ctaHref: "/games?sort=newest" }),
    s("popular_categories", "Browse categories", 8),
    s("editors_picks", "Editor's picks", 8, { display: "grid" }),
    s("most_played", "Most played", 12, { ctaLabel: "See all", ctaHref: "/games?sort=popular" }),
  ];
}

const AUTO_QUERIES = {
  trending: { match: {}, sort: { "flags.trending": -1, "stats.plays": -1, _id: -1 }, ratingAvg: false },
  most_played: { match: {}, sort: { "stats.plays": -1, _id: -1 }, ratingAvg: false },
  recently_added: { match: {}, sort: { publishedAt: -1, _id: -1 }, ratingAvg: false },
  editors_picks: { match: { "flags.editorsPick": true }, sort: { editorialPriority: -1, "stats.plays": -1, _id: -1 }, ratingAvg: false },
} as const;

const RECOMMENDED_STAGE = {
  $addFields: {
    _rec: {
      $add: [
        // Bayesian-ish average: pulls low-count ratings toward 3.5.
        { $multiply: [2, { $divide: [{ $add: [{ $ifNull: ["$stats.ratingSum", 0] }, 3.5 * 5] }, { $add: [{ $ifNull: ["$stats.ratingCount", 0] }, 5] }] }] },
        { $log10: { $add: [{ $ifNull: ["$stats.plays", 0] }, 1] } },
      ],
    },
  },
};

function cta(section: HomepageSection): { ctaLabel: string | null; ctaHref: string | null } {
  const href = section.ctaHref && isSafeHref(section.ctaHref) ? section.ctaHref : null;
  return { ctaLabel: href ? (section.ctaLabel ?? null) : null, ctaHref: href };
}

async function resolveSection(section: HomepageSection): Promise<HomeSectionDTO | null> {
  const limit = clampInt(section.limit, 1, 24, 12);
  const base = { id: section.id, title: section.title, subtitle: section.subtitle ?? null };
  const display = section.display ?? "row";
  const cards = (type: "trending" | "most_played" | "recently_added" | "editors_picks" | "recommended" | "custom_games" | "collection", games: GameCardDTO[], c = cta(section)): HomeSectionDTO | null =>
    games.length ? { ...base, type, display, games, ...c } : null;

  switch (section.type) {
    case "hero": {
      const ids = section.gameIds ?? [];
      const games = ids.length
        ? await getGameDetailsByObjectIds(ids, Math.min(limit, 6))
        : await getGameDetailsByObjectIds(
            (await queryCards({ "flags.featured": true }, { editorialPriority: -1, "stats.plays": -1, _id: -1 }, Math.min(limit, 6))).flatMap((g) => {
              const o = parseObjectId(g.id);
              return o ? [o] : [];
            }),
            6,
          );
      return games.length ? { ...base, type: "hero", games, ...cta(section) } : null;
    }
    case "trending":
    case "most_played":
    case "recently_added":
    case "editors_picks": {
      const q = AUTO_QUERIES[section.type];
      return cards(section.type, await queryCards(q.match, q.sort, limit));
    }
    case "recommended":
      return cards("recommended", await queryCards({}, { _rec: -1, _id: -1 }, limit, { extraStages: [RECOMMENDED_STAGE] }));
    case "custom_games":
      return cards("custom_games", await getGameCardsByObjectIds(section.gameIds ?? [], limit));
    case "collection": {
      if (!section.collectionId) return null;
      const col = await (await cols.collections()).findOne({ _id: section.collectionId, visible: true }, { maxTimeMS: queryTimeout() });
      if (!col) return null;
      const own = cta(section);
      return cards("collection", await getGameCardsByObjectIds(col.gameIds ?? [], limit), {
        ctaLabel: own.ctaLabel ?? "View collection",
        ctaHref: own.ctaHref ?? `/collections/${col.slug}`,
      });
    }
    case "popular_categories": {
      const cats = (await listCategories({ withCounts: true })).filter((c) => c.gameCount > 0).sort((a, b) => b.gameCount - a.gameCount).slice(0, limit);
      return cats.length ? { ...base, type: "popular_categories", categories: cats } : null;
    }
    case "banner": {
      if (!section.bannerId) return null;
      const b = await (await cols.banners()).findOne({ _id: section.bannerId, ...activeBannerFilter(new Date()) }, { maxTimeMS: queryTimeout() });
      return b ? { id: section.id, type: "banner", title: section.title, banner: toBannerDTO(b) } : null;
    }
    case "ad": {
      const key = AD_SLOT_KEYS.find((k) => k === section.adPlacementKey);
      if (!key) return null;
      const ad = (await getAdSlots())[key];
      return ad ? { id: section.id, type: "ad", title: section.title, ad } : null;
    }
    default:
      return null;
  }
}

/**
 * Resolved homepage sections. `previewConfigId` loads any config (e.g. a
 * draft) by id — the CALLER must have verified the admin session first.
 */
export async function getResolvedHomepage(opts: { previewConfigId?: string } = {}): Promise<HomeSectionDTO[]> {
  const configs = await cols.homepageConfigs();
  let config: HomepageConfigDoc | null = null;
  if (opts.previewConfigId) {
    const id = parseObjectId(opts.previewConfigId);
    if (id) config = await configs.findOne({ _id: id }, { maxTimeMS: queryTimeout() });
  } else {
    config = await configs.findOne({ status: "published" }, { sort: { version: -1 }, maxTimeMS: queryTimeout() });
  }
  const sections = (config?.sections ?? defaultSections()).filter((s) => s.visible).slice(0, 30);
  const resolved = await Promise.all(sections.map((s) => resolveSection(s)));
  return resolved.filter((s): s is HomeSectionDTO => s !== null);
}
