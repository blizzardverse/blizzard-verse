/**
 * Admin data transfer types. Pure types (no runtime, no server-only) so
 * client components can `import type` them. Ids are hex strings, dates ISO.
 * Admin DTOs are allow-lists too: secrets (password hashes, MFA seeds,
 * session tokens, IP hashes) are never included.
 */
import type {
  AdSlotKey,
  Device,
  GameSourceType,
  GameStatus,
  HomepageSectionType,
  NavigationMenuDoc,
  Orientation,
  Permission,
  PrivilegedPermission,
  SiteSettings,
} from "@/server/models/types";

export interface PageResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface AdminViewer {
  id: string;
  name: string;
  email: string;
  isOwner: boolean;
  /**
   * Everything the role grants (privileged included) — for showing UI controls.
   * Privileged actions still need an active elevation; the API answers 403
   * {elevation:"required"} and the client opens the elevation dialog.
   */
  permissions: Permission[];
  /** Currently effective permissions (standing + elevated). */
  effective: Permission[];
  /** Privileged permissions this admin may request through JIT elevation. */
  elevatable: PrivilegedPermission[];
  elevation: ElevationDTO | null;
  jit: { maxMinutes: number; requireApproval: boolean };
  mfaEnabled: boolean;
  lockdown: { enabled: boolean; reason: string | null };
}

export interface ElevationDTO {
  grantId: string;
  permissions: PrivilegedPermission[];
  until: string;
}

export interface ElevationGrantDTO {
  id: string;
  user: { id: string; name: string; email: string };
  permissions: PrivilegedPermission[];
  reason: string;
  durationMinutes: number;
  status: "pending" | "active" | "denied" | "expired" | "revoked";
  requestedAt: string;
  decidedAt: string | null;
  activeUntil: string | null;
  approvedBy: string | null;
  revokedBy: string | null;
  isMine: boolean;
  isCurrentSession: boolean;
}

export interface SeoInputDTO {
  title: string | null;
  description: string | null;
  canonicalUrl: string | null;
  ogImage: string | null;
  noindex: boolean;
}

export interface OptionDTO {
  id: string;
  label: string;
}

/* ------------------------------ Games ------------------------------ */

export interface GameRowDTO {
  id: string;
  title: string;
  slug: string;
  status: GameStatus;
  category: OptionDTO | null;
  sourceType: GameSourceType;
  plays: number;
  rating: { average: number; count: number } | null;
  flags: { featured: boolean; trending: boolean; popular: boolean; editorsPick: boolean };
  editorialPriority: number;
  thumbnail: string | null;
  publishAt: string | null;
  updatedAt: string;
  /** games.write, or games.write_own and created by the viewer. */
  canEdit: boolean;
}

export interface GameRefDTO {
  id: string;
  title: string;
  slug: string;
  status: GameStatus;
  thumbnail: string | null;
}

export interface GameEditDTO {
  id: string;
  /** Whether the viewer may edit this game (ownership-aware). */
  canEdit: boolean;
  slug: string;
  title: string;
  shortDescription: string;
  description: string;
  instructions: string;
  controls: { input: string; action: string }[];
  categoryId: string | null;
  tagIds: string[];
  devices: Device[];
  orientation: Orientation;
  aspectRatio: string;
  minViewport: { width: number; height: number };
  capabilities: { restart: boolean; mute: boolean; save: boolean };
  scoring: { enabled: boolean; maxScore: number; maxScorePerSecond: number; minDurationMs: number; lowerIsBetter: boolean; replay: "none" | "2048-v1" };
  achievements: { id: string; name: string; description: string }[];
  source: { type: GameSourceType; packageId: string | null; url: string | null };
  images: { thumbnail: string | null; banner: string | null; icon: string | null };
  flags: { featured: boolean; trending: boolean; popular: boolean; editorsPick: boolean };
  editorialPriority: number;
  status: GameStatus;
  publishAt: string | null;
  publishedAt: string | null;
  seo: SeoInputDTO;
  stats: { plays: number; ratingCount: number; ratingAverage: number | null; favorites: number };
  createdAt: string;
  updatedAt: string;
}

export interface PackageDTO {
  id: string;
  version: string;
  status: "validating" | "ready" | "rejected";
  scan: { status: "clean" | "infected" | "skipped" | "error"; engine: string | null; detail: string | null };
  errors: string[];
  entry: string;
  fileCount: number;
  totalBytes: number;
  zipBytes: number;
  sha256: string;
  createdAt: string;
  active: boolean;
}

/* ----------------------------- Taxonomy ----------------------------- */

export interface CategoryAdminDTO {
  id: string;
  slug: string;
  name: string;
  description: string;
  icon: string | null;
  artwork: string | null;
  order: number;
  visible: boolean;
  seo: SeoInputDTO;
  gameCount: number;
  updatedAt: string;
}

export interface TagAdminDTO {
  id: string;
  slug: string;
  name: string;
  visible: boolean;
  gameCount: number;
  updatedAt: string;
}

export interface CollectionAdminDTO {
  id: string;
  slug: string;
  name: string;
  description: string;
  artwork: string | null;
  order: number;
  visible: boolean;
  seo: SeoInputDTO;
  games: GameRefDTO[];
  updatedAt: string;
}

/* ------------------------------ Content ----------------------------- */

export interface HomepageSectionInputDTO {
  id: string;
  type: HomepageSectionType;
  title: string;
  subtitle: string | null;
  visible: boolean;
  limit: number;
  gameIds: string[];
  collectionId: string | null;
  bannerId: string | null;
  adPlacementKey: AdSlotKey | null;
  ctaLabel: string | null;
  ctaHref: string | null;
  display: "row" | "grid" | "large";
}

export interface HomepageConfigDTO {
  id: string;
  version: number;
  status: "draft" | "published" | "scheduled" | "superseded";
  sections: HomepageSectionInputDTO[];
  publishAt: string | null;
  publishedAt: string | null;
  note: string | null;
  createdAt: string;
  createdByEmail: string | null;
}

export interface BannerAdminDTO {
  id: string;
  name: string;
  kind: "announcement" | "promotion";
  message: string;
  linkLabel: string | null;
  linkHref: string | null;
  image: string | null;
  active: boolean;
  startsAt: string | null;
  endsAt: string | null;
  dismissible: boolean;
  updatedAt: string;
}

export interface StaticPageAdminDTO {
  id: string;
  slug: string;
  title: string;
  body: string;
  published: boolean;
  seo: SeoInputDTO;
  updatedAt: string;
}

export type MenuKey = NavigationMenuDoc["key"];

export interface MenuAdminDTO {
  key: MenuKey;
  items: { label: string; href: string }[];
  updatedAt: string | null;
}

export interface MediaAdminDTO {
  id: string;
  url: string;
  alt: string;
  contentType: string;
  bytes: number;
  width: number | null;
  height: number | null;
  createdAt: string;
}

export interface MediaUsageDTO {
  type: string;
  id: string;
  label: string;
  field: string;
}

/* ---------------------------- Moderation ---------------------------- */

export interface ReviewAdminDTO {
  id: string;
  game: { id: string; title: string; slug: string } | null;
  rating: number;
  comment: string | null;
  nickname: string | null;
  status: "visible" | "hidden" | "pending";
  createdAt: string;
}

export interface ReportAdminDTO {
  id: string;
  game: { id: string; title: string; slug: string } | null;
  reason: "broken" | "inappropriate" | "copyright" | "performance" | "other";
  details: string | null;
  status: "open" | "resolved" | "dismissed";
  resolvedByEmail: string | null;
  resolvedAt: string | null;
  note: string | null;
  createdAt: string;
}

export interface LeaderboardEntryAdminDTO {
  id: string;
  game: { id: string; title: string; slug: string } | null;
  nickname: string;
  score: number;
  durationMs: number;
  verified: boolean;
  status: "accepted" | "flagged" | "rejected";
  flags: string[];
  createdAt: string;
}

/* ------------------------------- Ads -------------------------------- */

export interface AdPlacementAdminDTO {
  key: AdSlotKey;
  name: string;
  enabled: boolean;
  provider: "house" | "adsense";
  house: { imageUrl: string; href: string; alt: string } | null;
  adsense: { client: string; slot: string; format: "auto" | "rectangle" | "horizontal" } | null;
  skipAfterSeconds: number;
  updatedAt: string | null;
}

/* ------------------------------ System ------------------------------ */

export interface AdminUserRowDTO {
  id: string;
  name: string;
  email: string;
  isOwner: boolean;
  status: "active" | "disabled";
  role: { id: string; key: string; name: string } | null;
  mfaEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  isSelf: boolean;
}

export interface RoleDTO {
  id: string;
  key: string;
  name: string;
  description: string;
  permissions: Permission[];
  system: boolean;
  userCount: number;
}

export interface AuditLogDTO {
  id: string;
  actorEmail: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  meta: Record<string, string | number | boolean | null>;
  /** Short form of the keyed IP hash (correlation only); the IP itself is only revealed on demand (audited). */
  ipHash: string | null;
  ipRevealable: boolean;
  createdAt: string;
}

/** Settings as sent to the admin UI: the lockdown block is flattened to JSON-safe values. */
export type SettingsDTO = Omit<SiteSettings, "security"> & {
  security: Omit<SiteSettings["security"], "lockdown"> & { lockdown: { enabled: boolean; reason: string | null; since: string | null } };
};

export interface SeoOverviewDTO {
  defaults: { titleTemplate: string; description: string; ogImage: string | null; googleSiteVerification: string | null };
  noindex: { type: "game" | "category" | "collection" | "page"; id: string; label: string; slug: string }[];
  missingDescriptions: { type: "game" | "category" | "collection" | "page"; id: string; label: string; slug: string }[];
}

/* ----------------------------- Analytics ---------------------------- */

export interface AnalyticsReportDTO {
  from: string; // YYYY-MM-DD
  to: string;
  event: string | null;
  game: OptionDTO | null;
  daily: { day: string; count: number }[];
  byEvent: { name: string; count: number }[];
  byGame: { id: string | null; title: string; count: number }[];
  totals: { events: number; uniqueVisitors: number; avgSessionMs: number | null; sessions: number };
}
