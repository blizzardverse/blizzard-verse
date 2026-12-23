import "server-only";
import { gameBySlug, playUrl } from "@/content/catalog";
import type { CategoryDoc, GameDoc, GamePackageDoc, TagDoc } from "@/server/models/types";
import { assertAllowedEmbedUrl } from "@/server/security/url-safety";
import { gameAssetUrl } from "@/server/storage";
import type { CategoryRef, GameCardDTO, GameDetailDTO, LaunchDTO } from "@/types/dto";
import { hex, iso, safeAssetUrl, toSeoDTO } from "@/server/services/shared/mappers";

export const NEW_GAME_DAYS = 14;

export type CategoryMap = ReadonlyMap<string, CategoryRef>;

/** Fields needed to build a card — used as the projection for list queries. */
export const CARD_PROJECTION = {
  _id: 1,
  slug: 1,
  title: 1,
  shortDescription: 1,
  images: 1,
  categoryId: 1,
  devices: 1,
  stats: 1,
  publishedAt: 1,
  flags: 1,
} as const;

export type GameCardSource = Pick<GameDoc, "_id" | "slug" | "title" | "shortDescription" | "images" | "categoryId" | "devices" | "stats" | "publishedAt" | "flags">;

export function categoryMapFrom(categories: Pick<CategoryDoc, "_id" | "slug" | "name">[]): CategoryMap {
  return new Map(categories.map((c) => [hex(c._id), { slug: c.slug, name: c.name }]));
}

export function ratingOf(stats: GameDoc["stats"] | undefined): { average: number; count: number } | null {
  const count = stats?.ratingCount ?? 0;
  if (count < 1) return null;
  return { average: Math.round(((stats?.ratingSum ?? 0) / count) * 10) / 10, count };
}

export function toGameCard(doc: GameCardSource, categoryMap: CategoryMap, now: Date = new Date()): GameCardDTO {
  const publishedAt = doc.publishedAt ?? null;
  return {
    id: hex(doc._id),
    slug: doc.slug,
    title: doc.title,
    shortDescription: doc.shortDescription ?? "",
    thumbnail: safeAssetUrl(doc.images?.thumbnail),
    category: doc.categoryId ? (categoryMap.get(hex(doc.categoryId)) ?? null) : null,
    devices: [...(doc.devices ?? [])],
    plays: doc.stats?.plays ?? 0,
    rating: ratingOf(doc.stats),
    isNew: publishedAt ? now.getTime() - publishedAt.getTime() < NEW_GAME_DAYS * 86400_000 : false,
    flags: {
      featured: doc.flags?.featured === true,
      trending: doc.flags?.trending === true,
      editorsPick: doc.flags?.editorsPick === true,
    },
  };
}

export function launchFor(game: GameDoc, pkg: GamePackageDoc | null, embedAllowlist: readonly string[]): LaunchDTO | null {
  if (game.source.type === "package") {
    if (!pkg || pkg.status !== "ready") return null;
    return { kind: "package", url: gameAssetUrl(pkg.storagePrefix, pkg.entry) };
  }
  if (game.source.type === "built-in") return gameBySlug(game.slug) ? { kind: "built-in", url: playUrl(game.slug) } : null;
  const url = game.source.url;
  if (!url) return null;
  try {
    const safe = assertAllowedEmbedUrl(url, embedAllowlist);
    return { kind: game.source.type, url: safe.toString() };
  } catch {
    return null;
  }
}

export function toGameDetail(
  game: GameDoc,
  ctx: { categoryMap: CategoryMap; tags: Pick<TagDoc, "_id" | "slug" | "name">[]; pkg: GamePackageDoc | null; embedAllowlist: readonly string[] },
): GameDetailDTO {
  const tagById = new Map(ctx.tags.map((t) => [hex(t._id), t]));
  return {
    ...toGameCard(game, ctx.categoryMap),
    description: game.description ?? "",
    instructions: game.instructions ?? "",
    controls: (game.controls ?? []).map((c) => ({ input: c.input, action: c.action })),
    tags: (game.tagIds ?? []).flatMap((id) => {
      const t = tagById.get(hex(id));
      return t ? [{ slug: t.slug, name: t.name }] : [];
    }),
    orientation: game.orientation ?? "any",
    aspectRatio: game.aspectRatio ?? "16:9",
    minViewport: { width: game.minViewport?.width ?? 320, height: game.minViewport?.height ?? 480 },
    capabilities: {
      restart: game.capabilities?.restart === true,
      mute: game.capabilities?.mute === true,
      save: game.capabilities?.save === true,
    },
    scoring: { enabled: game.scoring?.enabled === true, lowerIsBetter: game.scoring?.lowerIsBetter === true },
    achievements: (game.achievements ?? []).map((a) => ({ id: a.id, name: a.name, description: a.description })),
    banner: safeAssetUrl(game.images?.banner),
    icon: safeAssetUrl(game.images?.icon),
    launch: launchFor(game, ctx.pkg, ctx.embedAllowlist),
    publishedAt: iso(game.publishedAt),
    updatedAt: iso(game.updatedAt) ?? new Date(0).toISOString(),
    seo: toSeoDTO(game.seo),
  };
}
