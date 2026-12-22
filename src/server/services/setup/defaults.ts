import "server-only";
import { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { PERMISSIONS, type AdSlotKey, type NavigationMenuDoc, type Permission, type StaticPageDoc } from "@/server/models/types";
import { DEFAULT_SETTINGS } from "@/server/services/settings";

/**
 * System roles (least privilege). Privileged permissions (PRIVILEGED_PERMISSIONS)
 * listed here are only usable through JIT elevation — owners included.
 */
export const DEFAULT_ROLES: { key: string; name: string; description: string; permissions: Permission[] }[] = [
  { key: "owner", name: "Owner", description: "Everything, including owner-only user management. Privileged actions need elevation.", permissions: [...PERMISSIONS] },
  {
    key: "admin",
    name: "Administrator",
    description: "Manages all content and site settings. No admin-user or security management.",
    permissions: PERMISSIONS.filter((p) => p !== "users.manage" && p !== "security.manage"),
  },
  {
    key: "editor",
    name: "Editor",
    description: "Creates games and edits their own; manages taxonomy and site content.",
    permissions: ["games.read", "games.write_own", "uploads.write", "taxonomy.write", "content.write"],
  },
  { key: "moderator", name: "Moderator", description: "Moderates reviews, reports and leaderboards.", permissions: ["games.read", "moderation.manage"] },
  { key: "analyst", name: "Analyst", description: "Read-only access to analytics.", permissions: ["analytics.read"] },
  { key: "security", name: "Security", description: "Security center and audit log (both through elevation).", permissions: ["security.manage", "audit.read"] },
];

export const DEFAULT_MENUS: Record<NavigationMenuDoc["key"], { label: string; href: string }[]> = {
  header: [
    { label: "Games", href: "/games" },
    { label: "Categories", href: "/categories" },
    { label: "New", href: "/games?sort=newest" },
    { label: "Popular", href: "/games?sort=popular" },
  ],
  footer_primary: [
    { label: "All games", href: "/games" },
    { label: "Categories", href: "/categories" },
    { label: "Favorites", href: "/favorites" },
  ],
  footer_secondary: [
    { label: "About", href: "/about" },
    { label: "Contact", href: "/contact" },
  ],
  footer_legal: [
    { label: "Privacy policy", href: "/privacy-policy" },
    { label: "Terms of use", href: "/terms" },
    { label: "DMCA", href: "/dmca" },
  ],
};

const CONFIGURE = "**[Configure in Admin → Pages]**";

/** Starter pages. Business/legal details are deliberately NOT invented; placeholders must be completed by the operator. */
export const DEFAULT_PAGES: Pick<StaticPageDoc, "slug" | "title" | "body">[] = [
  {
    slug: "about",
    title: "About",
    body: `BlizzardVerse is a collection of free HTML5 games that run directly in your browser — no downloads, no installs and no account needed.\n\nEvery game runs in an isolated sandbox and works on desktop, and most on phones and tablets too.\n\n${CONFIGURE} Add information about who operates this site.`,
  },
  {
    slug: "contact",
    title: "Contact",
    body: `${CONFIGURE} Add your contact details here (for example a support email address or contact form). Until then, no contact channel has been configured.\n\nTo report a problem with a specific game, use the **Report** button on that game's page.`,
  },
  {
    slug: "privacy-policy",
    title: "Privacy policy",
    body: `> ${CONFIGURE} This is a starting template, not legal advice. Have it reviewed and complete every placeholder before going live.\n\n## Who is responsible\n\n[Operator name, address and contact — configure in Admin → Pages]\n\n## What we store\n\n- **Anonymous player id:** a random identifier in a first-party cookie. The server only stores a salted hash of it. It is used to keep one rating per game, prevent abuse of leaderboards and count unique visitors.\n- **Gameplay data on your device:** favorites, recently played games, preferences and game saves are kept in your browser's local storage and never leave your device unless a game submits a score.\n- **Scores and reviews:** the nickname, score, rating and comment you submit.\n- **Analytics:** first-party usage events (for example which game was launched). Raw events are deleted automatically after the configured retention period; only daily totals are kept.\n- **Security logs:** hashed IP addresses for rate limiting and abuse prevention.\n\n## Advertising\n\n[Describe ad partners and consent handling if ads are enabled — configure in Admin → Pages]\n\n## Your rights\n\n[Describe how visitors can exercise their data protection rights — configure in Admin → Pages]`,
  },
  {
    slug: "terms",
    title: "Terms of use",
    body: `> ${CONFIGURE} This is a starting template, not legal advice. Complete it before going live.\n\n## Using the site\n\nThe games on this site are provided for personal, non-commercial entertainment, free of charge and as-is.\n\n## Player content\n\nNicknames, reviews and scores you submit must not be offensive, misleading or infringe anyone's rights. We may remove content and leaderboard entries at our discretion.\n\n## Operator and governing law\n\n[Operator details and governing law — configure in Admin → Pages]`,
  },
  {
    slug: "dmca",
    title: "Copyright / DMCA",
    body: `If you believe content on this site infringes your copyright, send a notice that includes:\n\n1. Identification of the copyrighted work.\n2. The URL of the game or page in question.\n3. Your contact information.\n4. A statement of good-faith belief that the use is not authorized.\n5. A statement, under penalty of perjury, that the information is accurate and that you are the owner or authorized to act on the owner's behalf.\n6. Your physical or electronic signature.\n\n**Designated agent:** [Name and contact address — configure in Admin → Pages]`,
  },
];

export const DEFAULT_AD_PLACEMENTS: { key: AdSlotKey; name: string }[] = [
  { key: "home_top", name: "Home — top" },
  { key: "home_mid", name: "Home — between sections" },
  { key: "games_list", name: "Game list" },
  { key: "game_sidebar", name: "Game page — sidebar" },
  { key: "game_below", name: "Game page — below player" },
  { key: "pre_game", name: "Before game (interstitial)" },
  { key: "post_game", name: "After game over" },
];

/** Idempotent: inserts missing defaults, never overwrites operator edits. Returns counts of inserted docs. */
export async function ensureDefaults(): Promise<Record<string, number>> {
  const now = new Date();
  const out = { roles: 0, settings: 0, menus: 0, pages: 0, adPlacements: 0 };
  const roles = await cols.adminRoles();
  for (const r of DEFAULT_ROLES) {
    const res = await roles.updateOne(
      { key: r.key },
      { $setOnInsert: { _id: new ObjectId(), key: r.key, name: r.name, description: r.description, permissions: r.permissions, system: true, createdAt: now, updatedAt: now } },
      { upsert: true },
    );
    out.roles += res.upsertedCount;
  }
  // System roles are read-only in the UI and defined in code: keep their permissions in sync
  // (new permissions, least-privilege changes).
  for (const r of DEFAULT_ROLES) await roles.updateOne({ key: r.key, system: true }, { $set: { permissions: r.permissions } });

  const settings = await (await cols.settings()).updateOne(
    { key: "site" },
    { $setOnInsert: { _id: new ObjectId(), key: "site", value: DEFAULT_SETTINGS, createdAt: now, updatedAt: now } },
    { upsert: true },
  );
  out.settings = settings.upsertedCount;

  const menus = await cols.menus();
  for (const [key, items] of Object.entries(DEFAULT_MENUS) as [NavigationMenuDoc["key"], NavigationMenuDoc["items"]][]) {
    const res = await menus.updateOne({ key }, { $setOnInsert: { _id: new ObjectId(), key, items, createdAt: now, updatedAt: now } }, { upsert: true });
    out.menus += res.upsertedCount;
  }

  const pages = await cols.staticPages();
  for (const p of DEFAULT_PAGES) {
    const res = await pages.updateOne(
      { slug: p.slug },
      { $setOnInsert: { _id: new ObjectId(), slug: p.slug, title: p.title, body: p.body, published: true, seo: {}, createdAt: now, updatedAt: now } },
      { upsert: true },
    );
    out.pages += res.upsertedCount;
  }

  const ads = await cols.adPlacements();
  for (const a of DEFAULT_AD_PLACEMENTS) {
    const res = await ads.updateOne(
      { key: a.key },
      { $setOnInsert: { _id: new ObjectId(), key: a.key, name: a.name, enabled: false, provider: "house", house: null, adsense: null, skipAfterSeconds: 5, createdAt: now, updatedAt: now } },
      { upsert: true },
    );
    out.adPlacements += res.upsertedCount;
  }
  return out;
}
