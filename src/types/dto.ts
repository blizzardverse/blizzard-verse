/**
 * Client-safe data transfer types shared by services, API routes and UI.
 * Public DTOs are an explicit allow-list: never spread DB documents into them.
 * ids are hex strings, dates are ISO strings.
 */

export type DeviceDTO = "desktop" | "mobile" | "tablet";
export type GameSort = "popular" | "newest" | "title" | "editorial" | "rating";
export type GameFilter = "featured" | "trending" | "new";

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface CategoryRef {
  slug: string;
  name: string;
}

export interface GameCardDTO {
  id: string;
  slug: string;
  title: string;
  shortDescription: string;
  thumbnail: string | null; // absolute URL or null
  category: CategoryRef | null;
  devices: DeviceDTO[];
  plays: number;
  rating: { average: number; count: number } | null; // null when count < 1
  isNew: boolean; // published within 14 days
  flags: { featured: boolean; trending: boolean; editorsPick: boolean };
}

export type LaunchDTO =
  | { kind: "package"; url: string } // GAME_ORIGIN/<prefix>/<entry>
  | { kind: "embed"; url: string }
  | { kind: "hosted"; url: string }
  | { kind: "built-in"; url: string }; // /play/<slug>/index.html on this site

export interface GameDetailDTO extends GameCardDTO {
  description: string; // markdown
  instructions: string;
  controls: { input: string; action: string }[];
  tags: CategoryRef[];
  orientation: "any" | "portrait" | "landscape";
  aspectRatio: string;
  minViewport: { width: number; height: number };
  capabilities: { restart: boolean; mute: boolean; save: boolean };
  scoring: { enabled: boolean; lowerIsBetter: boolean };
  achievements: { id: string; name: string; description: string }[];
  banner: string | null;
  icon: string | null;
  launch: LaunchDTO | null; // null = not launchable (e.g. package missing)
  publishedAt: string | null;
  updatedAt: string;
  seo: SeoDTO;
}

export interface SeoDTO {
  title: string | null;
  description: string | null;
  canonicalUrl: string | null;
  ogImage: string | null;
  noindex: boolean;
}

export interface CategoryDTO {
  id: string;
  slug: string;
  name: string;
  description: string;
  icon: string | null;
  artwork: string | null;
  gameCount: number;
  seo: SeoDTO;
}

export interface TagDTO {
  id: string;
  slug: string;
  name: string;
}

export interface CollectionDTO {
  id: string;
  slug: string;
  name: string;
  description: string;
  artwork: string | null;
  games: GameCardDTO[];
  seo: SeoDTO;
}

export interface BannerDTO {
  id: string;
  kind: "announcement" | "promotion";
  message: string;
  linkLabel: string | null;
  linkHref: string | null;
  image: string | null;
  dismissible: boolean;
}

export type AdSlotKeyDTO = "home_top" | "home_mid" | "games_list" | "game_sidebar" | "game_below" | "pre_game" | "post_game";

/** Monetization (additive): device toggles from Admin → Advertisements; `variant: "multiplex"` = AdSense Multiplex (data-ad-format="autorelaxed"). */
export interface AdSlotDevicesDTO {
  desktop: boolean;
  mobile: boolean;
}

export type AdSlotDTO =
  | { key: AdSlotKeyDTO; provider: "house"; imageUrl: string; href: string; alt: string; skipAfterSeconds: number; devices?: AdSlotDevicesDTO }
  | {
      key: AdSlotKeyDTO;
      provider: "adsense";
      client: string;
      slot: string;
      format: "auto" | "rectangle" | "horizontal";
      skipAfterSeconds: number;
      devices?: AdSlotDevicesDTO;
      variant?: "display" | "multiplex";
    }
  /** Development only: an outlined box marking where a real ad will appear (never sent in production). */
  | { key: AdSlotKeyDTO; provider: "preview"; skipAfterSeconds: number; devices?: AdSlotDevicesDTO; reason: string };

export type HomeSectionDTO =
  | { id: string; type: "hero"; title: string; subtitle: string | null; games: GameDetailDTO[]; ctaLabel: string | null; ctaHref: string | null }
  | {
      id: string;
      type: "trending" | "most_played" | "recently_added" | "editors_picks" | "recommended" | "custom_games" | "collection";
      title: string;
      subtitle: string | null;
      display: "row" | "grid" | "large";
      games: GameCardDTO[];
      ctaLabel: string | null;
      ctaHref: string | null; // e.g. /collections/<slug> or /games?sort=popular
    }
  | { id: string; type: "popular_categories"; title: string; subtitle: string | null; categories: CategoryDTO[] }
  | { id: string; type: "banner"; title: string; banner: BannerDTO }
  | { id: string; type: "ad"; title: string; ad: AdSlotDTO };

export interface NavItemDTO {
  label: string;
  href: string;
}

export interface PublicSiteDTO {
  brandName: string;
  tagline: string;
  logoText: string;
  contactEmail: string | null;
  businessAddress: string | null;
  social: NavItemDTO[];
  defaultSeo: { titleTemplate: string; description: string; ogImage: string | null };
  analyticsConsentMode: "opt-in" | "notice";
  historyRetentionDays: number;
  adsEnabled: boolean;
  leaderboardsEnabled: boolean;
  googleSiteVerification: string | null;
  menus: { header: NavItemDTO[]; footerPrimary: NavItemDTO[]; footerSecondary: NavItemDTO[]; footerLegal: NavItemDTO[] };
  announcement: BannerDTO | null;
}

export interface StaticPageDTO {
  slug: string;
  title: string;
  body: string; // markdown
  updatedAt: string;
  seo: SeoDTO;
}

export interface ReviewDTO {
  id: string;
  nickname: string | null;
  rating: number;
  comment: string | null;
  createdAt: string;
}

export interface LeaderboardRowDTO {
  rank: number;
  nickname: string;
  score: number;
  verified: boolean;
  createdAt: string;
}

export interface ScoreSessionDTO {
  token: string; // signed; opaque to the client
  expiresAt: string;
}

export interface ScoreResultDTO {
  accepted: boolean;
  verified: boolean;
  status: "accepted" | "flagged" | "rejected";
  rank: number | null;
  message: string;
}

export interface SearchSuggestionDTO {
  games: { slug: string; title: string; thumbnail: string | null; category: string | null }[];
  categories: CategoryRef[];
}

export interface DailyChallengeDTO {
  date: string; // YYYY-MM-DD UTC
  game: GameCardDTO;
  goal: string; // e.g. "Score 2,000 points in Frost 2048"
  targetScore: number | null;
}

/** Shape of every API error response. */
export interface ApiErrorDTO {
  error: { code: string; message: string; fields?: Record<string, string> };
}
