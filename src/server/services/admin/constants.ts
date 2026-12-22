/** Client-safe constants shared by admin services and UI. */
import type { AdSlotKey, HomepageSectionType, NavigationMenuDoc, Permission } from "@/server/models/types";

export const ADMIN_SECTION_TYPES = [
  "hero",
  "trending",
  "most_played",
  "recently_added",
  "popular_categories",
  "editors_picks",
  "recommended",
  "collection",
  "custom_games",
  "banner",
  "ad",
] as const satisfies readonly HomepageSectionType[];

export const SECTION_TYPE_INFO: Record<HomepageSectionType, { label: string; hint: string }> = {
  hero: { label: "Hero", hint: "Large spotlight of hand-picked games with an optional call to action." },
  trending: { label: "Trending", hint: "Automatic: games flagged trending, then by plays." },
  most_played: { label: "Most played", hint: "Automatic: by total plays." },
  recently_added: { label: "Recently added", hint: "Automatic: newest published games." },
  popular_categories: { label: "Popular categories", hint: "Automatic: visible categories." },
  editors_picks: { label: "Editor's picks", hint: "Automatic: games flagged editor's pick." },
  recommended: { label: "Recommended", hint: "Automatic: rating and plays mix." },
  collection: { label: "Collection", hint: "Games from one collection, in its order." },
  custom_games: { label: "Custom games", hint: "Hand-picked games, in your order." },
  banner: { label: "Banner", hint: "One promotion or announcement banner." },
  ad: { label: "Advertisement", hint: "One ad placement (only shown when ads are on)." },
};

export const AD_SLOT_KEYS = ["home_top", "home_mid", "games_list", "game_sidebar", "game_below", "pre_game", "post_game"] as const satisfies readonly AdSlotKey[];

export const AD_SLOT_INFO: Record<AdSlotKey, { label: string; hint: string }> = {
  home_top: { label: "Home — top", hint: "Below the hero on the homepage." },
  home_mid: { label: "Home — middle", hint: "Between homepage sections." },
  games_list: { label: "Game listings", hint: "Inside browse and search results." },
  game_sidebar: { label: "Game page — sidebar", hint: "Next to the player on wide screens." },
  game_below: { label: "Game page — below player", hint: "Under the game frame." },
  pre_game: { label: "Pre-game", hint: "Shown before a game starts; skippable." },
  post_game: { label: "Post-game", hint: "Shown on the game-over screen." },
};

export const MENU_KEYS = ["header", "footer_primary", "footer_secondary", "footer_legal"] as const satisfies readonly NavigationMenuDoc["key"][];

export const MENU_INFO: Record<(typeof MENU_KEYS)[number], { label: string; hint: string }> = {
  header: { label: "Header", hint: "Main navigation at the top of every page." },
  footer_primary: { label: "Footer — primary", hint: "First footer column." },
  footer_secondary: { label: "Footer — secondary", hint: "Second footer column." },
  footer_legal: { label: "Footer — legal", hint: "Small legal links at the very bottom." },
};

/** `privileged` = never standing; only usable during a time-boxed JIT elevation (see security/jit). */
export const PERMISSION_INFO: Record<Permission, { label: string; description: string; group: string; privileged?: boolean }> = {
  "games.read": { label: "View games", description: "See the game catalog in admin.", group: "Games" },
  "games.write": { label: "Edit all games", description: "Create, edit and duplicate any game.", group: "Games" },
  "games.write_own": { label: "Edit own games", description: "Create games and edit only the games you created.", group: "Games" },
  "games.publish": { label: "Publish games", description: "Publish, schedule, unpublish and archive.", group: "Games" },
  "games.delete": { label: "Delete games", description: "Permanently delete games.", group: "Games", privileged: true },
  "uploads.write": { label: "Upload packages", description: "Upload and activate game ZIP packages.", group: "Games" },
  "taxonomy.write": { label: "Manage taxonomy", description: "Categories, tags and collections.", group: "Catalog" },
  "content.write": { label: "Manage content", description: "Homepage, banners, pages, menus, SEO and media.", group: "Content" },
  "ads.write": { label: "Manage ads", description: "Ad placements and providers.", group: "Content", privileged: true },
  "moderation.manage": { label: "Moderate", description: "Reviews, reports and leaderboard flags.", group: "Community" },
  "analytics.read": { label: "View analytics", description: "Dashboard metrics, analytics and exports.", group: "Insights" },
  "settings.write": { label: "Site settings", description: "Brand, analytics, embeds, feature switches and security policy.", group: "System", privileged: true },
  "users.manage": { label: "Manage admins", description: "Admin users and roles; approve elevation requests.", group: "System", privileged: true },
  "audit.read": { label: "Read audit log", description: "See who changed what.", group: "System", privileged: true },
  "security.manage": { label: "Security center", description: "Alerts, IP blocks, lockdown, revoking sessions and elevations.", group: "System", privileged: true },
};

export const GAME_STATUS_INFO = {
  draft: { label: "Draft", tone: "neutral" },
  published: { label: "Published", tone: "success" },
  unpublished: { label: "Unpublished", tone: "warning" },
  scheduled: { label: "Scheduled", tone: "info" },
  archived: { label: "Archived", tone: "muted" },
} as const;

export const CATEGORY_ICON_KEYS = ["arcade", "puzzle", "action", "racing", "strategy", "casual", "sports", "adventure", "board", "word", "music", "shooter"] as const;

/** Typed confirmation phrase for destructive game deletion. */
export function deleteConfirmPhrase(slug: string): string {
  return `delete ${slug}`;
}
