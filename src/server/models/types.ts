import type { ObjectId } from "mongodb";

/**
 * Database document shapes. These are the single source of truth for what
 * is stored. Input validation lives in Zod schemas next to each feature's
 * service (src/server/services/<feature>/schemas.ts); public DTOs only ever
 * expose an explicit allow-list of these fields.
 *
 * Common conventions:
 *  - createdAt/updatedAt on every mutable doc; createdBy/updatedBy = AdminUser _id
 *  - slugs: lowercase [a-z0-9-], unique per collection
 *  - soft states via `status`, hard delete only where documented
 */

export interface Audited {
  createdAt: Date;
  updatedAt: Date;
  createdBy?: ObjectId | null;
  updatedBy?: ObjectId | null;
}

export interface SeoFields {
  title?: string | null;
  description?: string | null;
  canonicalUrl?: string | null;
  ogImage?: string | null; // media URL
  noindex?: boolean;
}

/* ------------------------------- Admin ------------------------------- */

export const PERMISSIONS = [
  "games.read",
  "games.write",
  "games.publish",
  "games.delete",
  "uploads.write",
  "taxonomy.write", // categories, tags, collections
  "content.write", // homepage, banners, pages, menus, seo, media
  "ads.write",
  "moderation.manage", // reviews, reports, leaderboard flags
  "analytics.read",
  "settings.write",
  "users.manage", // admin users + roles
  "audit.read",
  "games.write_own", // edit only games the admin created (ownership-scoped alternative to games.write)
  "security.manage", // security center: alerts, IP blocks, lockdown, session kill-switch
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/**
 * Privileged permissions are never "standing" (Just-In-Time access): even when
 * a role grants them, they are only effective during a time-boxed elevation
 * that the admin requests with a reason and step-up re-authentication. Owners
 * are not exempt. See src/server/security/jit/.
 */
export const PRIVILEGED_PERMISSIONS = [
  "users.manage",
  "settings.write",
  "security.manage",
  "games.delete",
  "ads.write",
  "audit.read",
] as const satisfies readonly Permission[];
export type PrivilegedPermission = (typeof PRIVILEGED_PERMISSIONS)[number];

export function isPrivileged(p: Permission): p is PrivilegedPermission {
  return (PRIVILEGED_PERMISSIONS as readonly string[]).includes(p);
}

export interface AdminRoleDoc extends Audited {
  _id: ObjectId;
  key: string; // "owner", "admin", "editor", custom
  name: string;
  description?: string;
  permissions: Permission[];
  /** System roles cannot be deleted or have permissions edited. */
  system: boolean;
}

export interface AdminUserDoc extends Audited {
  _id: ObjectId;
  email: string; // lowercased, unique
  name: string;
  passwordHash: string; // argon2id
  roleId: ObjectId;
  isOwner: boolean; // super-admin: implicit all permissions
  status: "active" | "disabled";
  mfa?: {
    enabled: boolean;
    secret?: string | null;
    enabledAt?: Date | null;
    lastUsedStep?: number | null;
    /** Single-use recovery codes (argon2id hashes; plaintext shown once on enable/regenerate). */
    recoveryCodes?: { hash: string; usedAt: Date | null }[];
  } | null; // secret encrypted at rest; lastUsedStep = TOTP replay guard
  passwordChangedAt: Date;
  /** argon2id hashes of the previous passwords (newest first, max 5) — reuse is refused. */
  passwordHistory?: string[];
  lastLoginAt?: Date | null;
  failedLogins: number;
  lockedUntil?: Date | null;
}

export interface AdminSessionDoc {
  _id: ObjectId;
  tokenHash: string; // sha256 of opaque cookie token, unique
  userId: ObjectId;
  csrfToken: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date; // TTL index
  ip?: string | null;
  userAgent?: string | null;
  mfaPending: boolean; // password OK, TOTP not yet verified
  revokedAt?: Date | null;
  /** Token rotation: the cookie token is replaced every ROTATE_MS; previous hash kept briefly for in-flight requests. */
  rotatedAt?: Date;
  previousTokenHash?: string | null;
  previousTokenValidUntil?: Date | null;
  /** Session binding: hash of the user agent at sign-in; a change is treated as possible hijacking. */
  uaHash?: string | null;
  ipHash?: string | null;
  /** Last successful step-up (password/TOTP) — required to be recent for JIT elevation. */
  reauthAt?: Date | null;
  /** Active JIT elevation for this session only. */
  elevation?: { grantId: ObjectId; permissions: PrivilegedPermission[]; until: Date } | null;
  /** CSRF token valid together with previousTokenHash during the rotation grace window. */
  previousCsrfToken?: string | null;
  /** Failed TOTP/recovery attempts while mfaPending (session is revoked at the limit). */
  mfaAttempts?: number;
}

/** JIT elevation requests/grants (audit trail; optional second-admin approval). */
export interface ElevationGrantDoc {
  _id: ObjectId;
  userId: ObjectId;
  sessionId: ObjectId;
  permissions: PrivilegedPermission[];
  reason: string; // required justification, plain text <= 300
  durationMinutes: number;
  status: "pending" | "active" | "denied" | "expired" | "revoked";
  requestedAt: Date;
  approvedBy?: ObjectId | null; // null = self-approved (allowed only when settings permit)
  decidedAt?: Date | null;
  activeUntil?: Date | null;
  revokedBy?: ObjectId | null;
  expiresAt: Date; // TTL for cleanup (long after activeUntil)
}

/* --------------------------- Security monitoring --------------------------- */

export type SecuritySeverity = "info" | "low" | "medium" | "high" | "critical";

export interface SecurityEventDoc {
  _id: ObjectId;
  type: string; // see src/server/security/detection/types.ts SecurityEventType
  severity: SecuritySeverity;
  ipHash?: string | null;
  actorId?: ObjectId | null;
  meta: Record<string, string | number | boolean | null>;
  createdAt: Date; // TTL (SECURITY_EVENT_RETENTION_DAYS)
}

export interface SecurityAlertDoc {
  _id: ObjectId;
  rule: string; // detection rule id
  severity: SecuritySeverity;
  summary: string;
  ipHash?: string | null;
  actorId?: ObjectId | null;
  count: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
  status: "open" | "acknowledged" | "resolved";
  actionsTaken: string[]; // e.g. "ip_blocked:30m", "sessions_revoked", "lockdown_enabled"
  notified: { webhook: boolean; email: boolean };
  /** Dedupe key within a rule (ipHash, actor id, account hash or "site"). */
  subject?: string;
  acknowledgedBy?: ObjectId | null;
  acknowledgedAt?: Date | null;
  resolvedBy?: ObjectId | null;
  resolvedAt?: Date | null;
  note?: string | null;
}

export interface IpBlockDoc {
  _id: ObjectId;
  ipHash: string; // unique
  reason: string;
  source: "auto" | "manual";
  createdBy?: ObjectId | null;
  createdAt: Date;
  expiresAt: Date; // TTL
}

export interface PasswordResetTokenDoc {
  _id: ObjectId;
  tokenHash: string;
  userId: ObjectId;
  expiresAt: Date; // TTL
  usedAt?: Date | null;
  createdAt: Date;
}

/* ------------------------------- Games ------------------------------- */

export type GameStatus = "draft" | "published" | "unpublished" | "scheduled" | "archived";
/** `built-in` games ship with the site (public/play); the others are added in the admin. */
export type GameSourceType = "package" | "embed" | "hosted" | "built-in";
export type Device = "desktop" | "mobile" | "tablet";
export type Orientation = "any" | "portrait" | "landscape";

export interface GameControl {
  input: string;
  action: string;
}

export interface GameScoringConfig {
  enabled: boolean;
  maxScore: number;
  maxScorePerSecond: number;
  minDurationMs: number;
  lowerIsBetter: boolean;
  replay: "none" | "2048-v1";
}

export interface AchievementDef {
  id: string;
  name: string;
  description: string;
}

export interface GameDoc extends Audited {
  _id: ObjectId;
  slug: string; // unique
  title: string;
  shortDescription: string;
  description: string; // markdown (rendered safely, no raw HTML)
  instructions: string;
  controls: GameControl[];
  categoryId: ObjectId | null;
  tagIds: ObjectId[];
  devices: Device[];
  orientation: Orientation;
  aspectRatio: string; // "16:9"
  minViewport: { width: number; height: number };
  capabilities: { restart: boolean; mute: boolean; save: boolean };
  scoring: GameScoringConfig;
  achievements: AchievementDef[];

  source: {
    type: GameSourceType;
    packageId?: ObjectId | null; // active GamePackage for type=package
    url?: string | null; // embed/hosted URL (validated against allowlist)
  };

  images: { thumbnail?: string | null; banner?: string | null; icon?: string | null };
  flags: { featured: boolean; trending: boolean; popular: boolean; editorsPick: boolean };
  editorialPriority: number; // higher first

  status: GameStatus;
  publishAt?: Date | null; // for scheduled
  publishedAt?: Date | null; // first publish
  seo: SeoFields;

  stats: { plays: number; ratingSum: number; ratingCount: number; favorites: number };
  /** Denormalized for search: lowercased title + tags + category name. */
  searchText: string;
}

export interface GamePackageDoc {
  _id: ObjectId;
  gameId: ObjectId | null;
  version: string;
  storagePrefix: string; // e.g. games/<packageId>/
  entry: string; // relative path, e.g. index.html
  fileCount: number;
  totalBytes: number;
  zipBytes: number;
  sha256: string;
  status: "validating" | "ready" | "rejected";
  scan: { status: "clean" | "infected" | "skipped" | "error"; engine?: string | null; detail?: string | null };
  errors: string[];
  manifest?: Record<string, unknown> | null;
  uploadedBy: ObjectId | null;
  createdAt: Date;
}

/* ----------------------------- Taxonomy ------------------------------ */

export interface CategoryDoc extends Audited {
  _id: ObjectId;
  slug: string;
  name: string;
  description: string;
  icon?: string | null; // icon key from the UI icon set
  artwork?: string | null; // media URL
  order: number;
  visible: boolean;
  seo: SeoFields;
}

export interface TagDoc extends Audited {
  _id: ObjectId;
  slug: string;
  name: string;
  visible: boolean;
}

export interface CollectionDoc extends Audited {
  _id: ObjectId;
  slug: string;
  name: string;
  description: string;
  artwork?: string | null;
  gameIds: ObjectId[]; // ordered
  order: number;
  visible: boolean;
  seo: SeoFields;
}

/* ------------------------------ Content ------------------------------ */

export type HomepageSectionType =
  | "hero"
  | "trending"
  | "most_played"
  | "recently_added"
  | "popular_categories"
  | "editors_picks"
  | "recommended"
  | "collection"
  | "custom_games"
  | "banner"
  | "ad";

export interface HomepageSection {
  id: string; // stable uuid
  type: HomepageSectionType;
  title: string;
  subtitle?: string | null;
  visible: boolean;
  limit: number;
  gameIds?: ObjectId[]; // hero / custom_games
  collectionId?: ObjectId | null;
  bannerId?: ObjectId | null;
  adPlacementKey?: string | null;
  ctaLabel?: string | null;
  ctaHref?: string | null; // internal path or allowlisted https URL
  display?: "row" | "grid" | "large";
}

export interface HomepageConfigDoc {
  _id: ObjectId;
  version: number; // increments
  status: "draft" | "published" | "scheduled" | "superseded";
  sections: HomepageSection[];
  publishAt?: Date | null;
  publishedAt?: Date | null;
  note?: string | null;
  createdAt: Date;
  createdBy?: ObjectId | null;
}

export interface BannerDoc extends Audited {
  _id: ObjectId;
  name: string;
  kind: "announcement" | "promotion";
  message: string;
  linkLabel?: string | null;
  linkHref?: string | null;
  image?: string | null;
  active: boolean;
  startsAt?: Date | null;
  endsAt?: Date | null;
  dismissible: boolean;
}

export interface StaticPageDoc extends Audited {
  _id: ObjectId;
  slug: "about" | "contact" | "privacy-policy" | "terms" | "dmca" | string;
  title: string;
  body: string; // markdown, rendered without raw HTML
  published: boolean;
  seo: SeoFields;
}

export interface NavItem {
  label: string;
  href: string; // internal path or https URL
}

export interface NavigationMenuDoc extends Audited {
  _id: ObjectId;
  key: "header" | "footer_primary" | "footer_secondary" | "footer_legal";
  items: NavItem[];
}

/* ------------------------- Player interactions ----------------------- */

export interface ReviewDoc {
  _id: ObjectId;
  gameId: ObjectId;
  anonIdHash: string; // hashed anon id; one review per game per anon id
  rating: number; // 1..5
  comment?: string | null; // plain text, max 500
  nickname?: string | null;
  status: "visible" | "hidden" | "pending";
  ipHash: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ReportDoc {
  _id: ObjectId;
  gameId: ObjectId;
  reason: "broken" | "inappropriate" | "copyright" | "performance" | "other";
  details?: string | null;
  anonIdHash: string;
  ipHash: string;
  status: "open" | "resolved" | "dismissed";
  resolvedBy?: ObjectId | null;
  resolvedAt?: Date | null;
  createdAt: Date;
}

export interface AnonymousSessionDoc {
  _id: ObjectId;
  anonIdHash: string;
  firstSeenAt: Date;
  lastSeenAt: Date; // TTL on lastSeenAt via retention
  sessions: number;
}

export interface ScoreSessionDoc {
  _id: ObjectId;
  nonce: string; // unique, single use
  gameId: ObjectId;
  anonIdHash: string;
  startedAt: Date;
  usedAt?: Date | null;
  expiresAt: Date; // TTL
}

export interface LeaderboardEntryDoc {
  _id: ObjectId;
  gameId: ObjectId;
  anonIdHash: string;
  nickname: string;
  score: number;
  durationMs: number;
  verified: boolean; // passed replay verification
  status: "accepted" | "flagged" | "rejected";
  flags: string[]; // reasons
  sessionNonce: string; // unique -> no duplicate submission
  createdAt: Date;
  reviewedBy?: ObjectId | null;
}

export interface AchievementDoc {
  _id: ObjectId;
  gameId: ObjectId;
  achievementId: string;
  anonIdHash: string;
  unlockedAt: Date;
}

/* ------------------------------ Analytics ---------------------------- */

export const ANALYTICS_EVENTS = [
  "game_impression",
  "game_launch",
  "game_session_start",
  "game_session_end",
  "game_fullscreen",
  "favorite_added",
  "favorite_removed",
  "search_performed",
  "category_view",
  "game_rating_submitted",
  "score_submitted",
  // Monetization engagement events (counts only; AdSense reports are the revenue source of truth).
  "ad_requested",
  "ad_completed",
  "ad_unavailable",
  "ad_reward_prompt",
  "ad_reward_accepted",
  "ad_reward_completed",
  "ad_reward_dismissed",
] as const;
export type AnalyticsEventName = (typeof ANALYTICS_EVENTS)[number];

/** Raw events: short retention (TTL), deduplicated by eventId. */
export interface AnalyticsEventDoc {
  _id: ObjectId;
  eventId: string; // client uuid, unique
  name: AnalyticsEventName;
  anonIdHash: string;
  gameId?: ObjectId | null;
  categoryId?: ObjectId | null;
  props: Record<string, string | number | boolean>;
  createdAt: Date; // TTL
}

/** Daily rollups: kept long-term, cheap to query. */
export interface AnalyticsDailyDoc {
  _id: ObjectId;
  day: string; // YYYY-MM-DD UTC
  name: AnalyticsEventName;
  gameId: ObjectId | null;
  categoryId: ObjectId | null;
  count: number;
  totalDurationMs?: number;
}

export interface AnalyticsVisitorDoc {
  _id: ObjectId;
  day: string;
  anonIdHash: string; // unique per day
  createdAt: Date;
}

/* ------------------------------ Ads ---------------------------------- */

export type AdSlotKey = "home_top" | "home_mid" | "games_list" | "game_sidebar" | "game_below" | "pre_game" | "post_game";

export interface AdPlacementDoc extends Audited {
  _id: ObjectId;
  key: AdSlotKey; // unique
  name: string;
  enabled: boolean;
  provider: "house" | "adsense";
  house?: { imageUrl: string; href: string; alt: string } | null;
  adsense?: { client: string; slot: string; format: "auto" | "rectangle" | "horizontal" } | null;
  /** pre_game: seconds before the skip button appears (0 = immediately skippable). */
  skipAfterSeconds?: number;
}

/* ---------------------------- Settings -------------------------------- */

export interface SiteSettings {
  brandName: string;
  tagline: string;
  logoText: string;
  contactEmail?: string | null; // never invented; empty until configured
  businessAddress?: string | null;
  social: { label: string; href: string }[];
  defaultSeo: { titleTemplate: string; description: string; ogImage?: string | null };
  analytics: { consentMode: "opt-in" | "notice"; historyRetentionDays: number };
  embedAllowlist: string[]; // hostnames allowed for embed/hosted games
  ads: { enabled: boolean };
  leaderboards: { enabled: boolean };
  reviews: { requireModeration: boolean };
  googleSiteVerification?: string | null;
  security: SecuritySettings;
}

export interface SecuritySettings {
  /** Admins must enroll TOTP before using the panel (always true in production). */
  requireMfa: boolean;
  /** JIT elevation: max minutes per grant; whether a second admin must approve. */
  jit: { maxMinutes: number; requireApproval: boolean };
  /** Emergency lockdown: blocks all admin mutations except security.manage holders; optionally freezes uploads/publishing. */
  lockdown: { enabled: boolean; reason: string | null; since: Date | null; by: ObjectId | null };
  /** Automatic responses taken by detection rules. */
  autoResponse: { blockIps: boolean; revokeSessionsOnHijack: boolean; lockdownOnCritical: boolean };
}

export interface SiteSettingsDoc extends Audited {
  _id: ObjectId;
  key: "site"; // singleton
  value: SiteSettings;
}

export interface MediaAssetDoc {
  _id: ObjectId;
  key: string; // storage key
  url: string;
  contentType: string;
  bytes: number;
  width?: number | null;
  height?: number | null;
  alt: string;
  uploadedBy: ObjectId | null;
  createdAt: Date;
}

export interface AuditLogDoc {
  _id: ObjectId;
  actorId: ObjectId | null;
  actorEmail?: string | null;
  action: string; // e.g. "game.publish", "auth.login.failed"
  targetType?: string | null;
  targetId?: string | null;
  meta: Record<string, string | number | boolean | null>;
  /** Client IP is personal data: stored as a keyed hash (for correlation) and encrypted (for authorized investigation). */
  ipHash?: string | null;
  ipEncrypted?: string | null;
  /** Tamper evidence: sha256(prevHash + canonical entry). Breaks in the chain are detectable by `pnpm security:verify-audit`. */
  prevHash?: string | null;
  hash?: string | null;
  /** Position in the hash chain (unique, partial index `seq_unique`). */
  seq?: number;
  createdAt: Date;
}

/** A player's own account: a name and a password. No email, nothing else about the person. */
export interface PlayerDoc {
  _id: ObjectId;
  name: string;
  /** The name without case, spaces and dashes; unique. */
  nameKey: string;
  passwordHash: string;
  /** Keyed hash of the recovery code that was shown once at sign-up. */
  codeHash: string;
  createdAt: Date;
  /** Day-precise is enough: moved at most twice a day. */
  lastSeenAt: Date;
  passwordChangedAt: Date;
}

export interface PlayerSessionDoc {
  _id: ObjectId;
  /** SHA-256 of the cookie; the cookie itself is never stored. */
  tokenHash: string;
  playerId: ObjectId;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date; // TTL
}

/** One game's saved progress, exactly as the game wrote it. */
export interface PlayerSaveDoc {
  _id: ObjectId;
  playerId: ObjectId;
  slug: string;
  /** JSON text, at most 32 KB. Text, so nothing in it can act as a database operator or key. */
  data: string;
  /** When the device saved it. An older save never replaces a newer one. */
  at: Date;
  updatedAt: Date;
}
