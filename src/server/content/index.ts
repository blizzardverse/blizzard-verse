import "server-only";
import { cache } from "react";
import { CATEGORIES, COLLECTIONS, GAMES, SEARCH_INDEX, gameBySlug, isNew, newestGames, playUrl, relatedGames, shelfOrder } from "@/content/catalog";
import { lockup, theme } from "@/content/lockup";
import { pageTexts } from "@/content/pages";
import { norm } from "@/content/search";
import type { CategorySlug, Collection, Game } from "@/content/types";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { DEFAULT_SETTINGS, getPublicSite } from "@/server/services/settings";
import { getGameBySlug, listGames, publishedGameFilter } from "@/server/services/games/public";
import { getStaticPage } from "@/server/services/pages/public";
import { getCollectionBySlug, listCollections } from "@/server/services/taxonomy/public";
import type { GameCardDTO, GameDetailDTO, LaunchDTO, PublicSiteDTO, SeoDTO } from "@/types/dto";
import { fromCms, servicesConfigured } from "./cms";

export { absoluteUrl, siteUrl } from "./url";

/** A game as the public site shows it, whether it ships with the site or was uploaded in the admin. */
export interface PublicGame extends Game {
  /** Uploaded games have one picture instead of rendered art. */
  cover: string | null;
  launch: LaunchDTO | null;
  capabilities: { restart: boolean; mute: boolean; save: boolean };
  aspectRatio: string;
  seo: SeoDTO | null;
  updatedAt: string;
}

const EMPTY_SITE: PublicSiteDTO = {
  brandName: DEFAULT_SETTINGS.brandName,
  tagline: DEFAULT_SETTINGS.tagline,
  logoText: DEFAULT_SETTINGS.logoText,
  contactEmail: null,
  businessAddress: null,
  social: [],
  defaultSeo: { titleTemplate: "%s | BlizzardVerse", description: "Free 3D browser games that open in seconds: endless runners, puzzles, racing, sports and action. No download, no account, and they run on the phone you have.", ogImage: null },
  analyticsConsentMode: "opt-in",
  historyRetentionDays: 365,
  adsEnabled: true,
  leaderboardsEnabled: false,
  googleSiteVerification: null,
  menus: { header: [], footerPrimary: [], footerSecondary: [], footerLegal: [] },
  announcement: null,
};

export interface SiteInfo extends PublicSiteDTO {
  /** Database-backed features (leaderboards, ratings, reports, statistics) are available. */
  services: boolean;
}

export const getSite = cache(async (): Promise<SiteInfo> => {
  const dto = await fromCms<PublicSiteDTO | null>("site", getPublicSite, null);
  const base = dto ?? EMPTY_SITE;
  return { ...base, contactEmail: base.contactEmail ?? process.env.CONTACT_EMAIL ?? null, googleSiteVerification: base.googleSiteVerification ?? process.env.GOOGLE_SITE_VERIFICATION ?? null, services: dto !== null };
});

function builtIn(g: Game): PublicGame {
  return { ...g, cover: null, launch: { kind: "built-in", url: playUrl(g.slug) }, capabilities: { restart: true, mute: true, save: true }, aspectRatio: "16:9", seo: null, updatedAt: g.released };
}

const PLAIN = { bg: "#1b2a6b", accent: "#ffc531", from: "#5a86f0", to: "#ff8a5c" };
const KNOWN = new Set<string>(CATEGORIES.map((c) => c.slug));
/** Categories used before the redesign, and by uploads, mapped onto the shelves the site has now. */
const OLD: Record<string, CategorySlug> = { strategy: "action", casual: "arcade", board: "sports", shooter: "action" };
const shelfOf = (slug: string | undefined): CategorySlug => (slug && KNOWN.has(slug) ? (slug as CategorySlug) : (OLD[slug ?? ""] ?? "arcade"));

function uploaded(c: GameCardDTO, d?: GameDetailDTO): PublicGame {
  return {
    slug: c.slug, title: c.title, line: c.shortDescription, about: d?.description ?? "", how: d?.instructions ?? "", controls: d?.controls ?? [], tips: [], category: shelfOf(c.category?.slug), tags: d?.tags.map((t) => t.slug) ?? [],
    devices: c.devices, orientation: d?.orientation ?? "any", scoring: { enabled: d?.scoring.enabled ?? false, maxScore: 0, maxScorePerSecond: 0, minDurationMs: 0, lowerIsBetter: d?.scoring.lowerIsBetter ?? false, replay: "none" },
    achievements: d?.achievements ?? [], rewards: [], breaks: false, released: d?.publishedAt?.slice(0, 10) ?? (c.isNew ? new Date().toISOString().slice(0, 10) : "2020-01-01"), version: "1", theme: theme(PLAIN), lockup: lockup(c.title), art: { v: "0", clip: false, hero: false, live: false, focus: 0.5 },
    cover: c.thumbnail, launch: d?.launch ?? null, capabilities: d?.capabilities ?? { restart: false, mute: false, save: false }, aspectRatio: d?.aspectRatio ?? "16:9", seo: d?.seo ?? null, updatedAt: d?.updatedAt ?? new Date(0).toISOString(),
  };
}

interface Shelves {
  extra: PublicGame[];
  /** Built-in games an admin has taken offline. */
  hidden: ReadonlySet<string>;
}
const getShelves = cache(async (): Promise<Shelves> => fromCms("games", async () => {
  const mine = GAMES.map((g) => g.slug);
  const games = await cols.games();
  const [list, off] = await Promise.all([
    listGames({ sort: "newest", pageSize: 48 }),
    games.find({ slug: { $in: mine }, $nor: [publishedGameFilter()] }, { projection: { slug: 1 }, maxTimeMS: queryTimeout() }).toArray(),
  ]);
  return { extra: list.items.filter((c) => !gameBySlug(c.slug)).map((c) => uploaded(c)), hidden: new Set(off.map((g) => g.slug)) };
}, { extra: [], hidden: new Set<string>() }));

/** Everything on the shelf, in display order. */
export const getGames = cache(async (): Promise<PublicGame[]> => {
  const { extra, hidden } = await getShelves();
  return [...shelfOrder().filter((g) => !hidden.has(g.slug)).map(builtIn), ...extra];
});

export const getNewest = cache(async (): Promise<PublicGame[]> => {
  const { extra, hidden } = await getShelves();
  return [...extra, ...newestGames().filter((g) => !hidden.has(g.slug)).map(builtIn)].sort((a, b) => b.released.localeCompare(a.released));
});

export const getGame = cache(async (slug: string): Promise<PublicGame | null> => {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const own = gameBySlug(slug);
  if (own) return (await getShelves()).hidden.has(slug) ? null : builtIn(own);
  const d = await fromCms("game", () => getGameBySlug(slug), null);
  return d ? uploaded(d, d) : null;
});

export async function getRelated(game: PublicGame, limit = 6): Promise<PublicGame[]> {
  const { hidden } = await getShelves();
  return relatedGames(game, limit + hidden.size).filter((g) => !hidden.has(g.slug)).slice(0, limit).map(builtIn);
}

/** Leaderboards and ratings exist only for games that have a record in the database. */
export const hasServerRecord = cache(async (slug: string): Promise<boolean> => fromCms("record", async () => (await (await cols.games()).countDocuments({ slug }, { limit: 1, maxTimeMS: queryTimeout() })) > 0, false));

export interface Rating { value: number; count: number }
/** Average of the visitors' star ratings. Null until somebody has rated the game: nothing is made up. */
export const getRating = cache(async (slug: string): Promise<Rating | null> => fromCms("rating", async () => {
  const g = await (await cols.games()).findOne({ slug }, { projection: { "stats.ratingSum": 1, "stats.ratingCount": 1 }, maxTimeMS: queryTimeout() });
  const count = g?.stats?.ratingCount ?? 0;
  return count > 0 ? { value: Math.round(((g?.stats.ratingSum ?? 0) / count) * 10) / 10, count } : null;
}, null));

export interface SearchItem { slug: string; title: string; line: string; words: string; theme: { accent: string; from: string }; art: { v: string; clip: boolean }; cover?: string }
/** What the browser needs to draw a globe and to search. Kept small: it is part of every page. */
export const getSearchItems = cache(async (): Promise<SearchItem[]> => {
  const words = new Map(SEARCH_INDEX.map((e) => [e.slug, e.words]));
  return (await getGames()).map((g) => ({ slug: g.slug, title: g.title, line: g.line, words: words.get(g.slug) ?? norm(`${g.title} ${g.category} ${g.line}`), theme: { accent: g.theme.accent, from: g.theme.from }, art: { v: g.art.v, clip: g.art.clip }, ...(g.cover ? { cover: g.cover } : {}) }));
});

export const getCategories = cache(async () => {
  const games = await getGames();
  return CATEGORIES.map((c) => ({ ...c, games: games.filter((g) => g.category === c.slug) })).filter((c) => c.games.length > 0);
});

/** Collections made in the admin come after ours; one with the same address replaces ours. */
const getOwnCollections = cache(async (): Promise<Collection[]> => fromCms("collections", async () => {
  const list = (await listCollections()).slice(0, 24);
  const full = await Promise.all(list.map((c) => getCollectionBySlug(c.slug)));
  return full.flatMap((c) => (c && c.games.length > 0 ? [{ slug: c.slug, name: c.name, intro: c.description, games: c.games.map((g) => g.slug) }] : []));
}, []));

export const getCollections = cache(async () => {
  const [games, own] = await Promise.all([getGames(), getOwnCollections()]);
  const by = new Map(games.map((g) => [g.slug, g])), edited = new Map(own.map((c) => [c.slug, c]));
  return [...COLLECTIONS.map((c) => edited.get(c.slug) ?? c), ...own.filter((c) => !COLLECTIONS.some((x) => x.slug === c.slug))]
    .map((c) => ({ ...c, games: c.games.flatMap((s) => by.get(s) ?? []) }))
    .filter((c) => c.games.length > 0);
});

export interface PublicPage { slug: string; title: string; description: string; body: string; updated: string; seo: SeoDTO | null }
const UNFINISHED = /\[?Configure in Admin|configure in Admin/i;
/** A page edited in the admin wins, unless it still contains the starter template's placeholders. */
export const getPage = cache(async (slug: string): Promise<PublicPage | null> => {
  const site = await getSite();
  const own = pageTexts({ brand: site.brandName, email: site.contactEmail, count: GAMES.length, accounts: site.services }).find((p) => p.slug === slug) ?? null;
  const edited = await fromCms("page", () => getStaticPage(slug), null);
  if (edited && !UNFINISHED.test(edited.body)) return { slug, title: edited.title, description: own?.description ?? edited.title, body: edited.body, updated: edited.updatedAt.slice(0, 10), seo: edited.seo };
  return own ? { slug: own.slug, title: own.title, description: own.description, body: own.body, updated: own.updated, seo: null } : null;
});

/** The time this page was built. Pages are rebuilt hourly, which is exact enough for a "New" label. */
export const buildTime = cache(async (): Promise<number> => Date.now());

export { isNew, servicesConfigured };
