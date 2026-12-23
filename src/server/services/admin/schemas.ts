/**
 * Zod schemas for every admin mutation/query. Bodies are z.strictObject
 * (unknown keys rejected). Values are only ever used as primitives when
 * building Mongo filters/updates.
 */
import { z } from "zod";
import { ADMIN_SECTION_TYPES, AD_SLOT_KEYS, MENU_KEYS } from "./constants";
import { objectIdSchema } from "@/server/services/shared/ids";
import { isSafeHref } from "@/server/security/url-safety";
import { PERMISSIONS, PRIVILEGED_PERMISSIONS } from "@/server/models/types";

export { objectIdSchema };

const trimmed = (max: number) => z.string().trim().max(max, `Use at most ${max} characters`);
const requiredText = (max: number, label = "This field") => z.string().trim().min(1, `${label} is required`).max(max, `Use at most ${max} characters`);
/** Optional text: "" and null become null. */
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));

export const adminSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Slug is required")
  .max(80, "Use at most 80 characters")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens");

export const safeHrefSchema = z
  .string()
  .trim()
  .min(1, "Link is required")
  .max(500, "Use at most 500 characters")
  .refine(isSafeHref, "Use an internal path (/games) or an https:// URL");

export const optSafeHref = z
  .string()
  .trim()
  .max(500)
  .nullable()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || isSafeHref(v), "Use an internal path (/games) or an https:// URL");

/** Image/media URL: http(s) absolute (dev media origin is http) or root-relative path. */
export function isImageUrl(v: string): boolean {
  if (/^\/(?!\/)/.test(v) && !v.includes("\\")) return true;
  try {
    const u = new URL(v);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password;
  } catch {
    return false;
  }
}

export const optImageUrl = z
  .string()
  .trim()
  .max(1000)
  .nullable()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || isImageUrl(v), "Use an uploaded image URL");

export const optHttpsUrl = z
  .string()
  .trim()
  .max(1000)
  .nullable()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => {
    if (v === null) return true;
    try {
      const u = new URL(v);
      return u.protocol === "https:" && !u.username && !u.password;
    } catch {
      return false;
    }
  }, "Use an absolute https:// URL");

export const seoSchema = z.strictObject({
  title: optText(70),
  description: optText(170),
  canonicalUrl: optHttpsUrl,
  ogImage: optImageUrl,
  noindex: z.boolean().default(false),
});
export type SeoInput = z.infer<typeof seoSchema>;

export const emptySeo: SeoInput = { title: null, description: null, canonicalUrl: null, ogImage: null, noindex: false };

/* ------------------------------ Queries ----------------------------- */

const pageNum = z.coerce.number().int().min(1).max(10_000).default(1);
const pageSizeNum = (def: number) => z.coerce.number().int().min(1).max(100).default(def);

export const GAME_STATUSES = ["draft", "published", "unpublished", "scheduled", "archived"] as const;
export const GAME_SORTS = ["updated", "title", "plays", "priority", "created"] as const;

export const gameListQuerySchema = z.object({
  q: z.string().trim().max(80).optional().transform((v) => (v ? v : undefined)),
  status: z.enum(GAME_STATUSES).optional().catch(undefined),
  category: objectIdSchema.optional().catch(undefined),
  sort: z.enum(GAME_SORTS).default("updated").catch("updated"),
  page: pageNum.catch(1),
  pageSize: pageSizeNum(20).catch(20),
});
export type GameListQuery = z.infer<typeof gameListQuerySchema>;

export const auditQuerySchema = z.object({
  action: z.string().trim().max(80).regex(/^[a-z0-9_.-]*$/i).optional().catch(undefined).transform((v) => (v ? v : undefined)),
  actor: z.string().trim().max(254).optional().catch(undefined).transform((v) => (v ? v.toLowerCase() : undefined)),
  targetType: z.string().trim().max(40).regex(/^[a-z_]*$/).optional().catch(undefined).transform((v) => (v ? v : undefined)),
  targetId: z.string().trim().max(64).regex(/^[a-zA-Z0-9_-]*$/).optional().catch(undefined).transform((v) => (v ? v : undefined)),
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  page: pageNum.catch(1),
  pageSize: pageSizeNum(50).catch(50),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;

export const moderationQuerySchema = z.object({
  status: z.string().trim().max(20).optional().catch(undefined),
  page: pageNum.catch(1),
  pageSize: pageSizeNum(25).catch(25),
});

export const dateRangeQuerySchema = z
  .object({
    from: z.iso.date().optional().catch(undefined),
    to: z.iso.date().optional().catch(undefined),
    gameId: objectIdSchema.optional().catch(undefined),
    event: z.string().trim().max(40).optional().catch(undefined),
  });

/* ------------------------------ Games ------------------------------- */

export const gameStatusActionSchema = z
  .strictObject({
    action: z.enum(["publish", "unpublish", "schedule", "archive", "draft"]),
    publishAt: z.iso.datetime({ offset: true }).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.action === "schedule") {
      if (!v.publishAt) ctx.addIssue({ code: "custom", path: ["publishAt"], message: "Choose a date and time" });
      else if (new Date(v.publishAt).getTime() <= Date.now() + 30_000) ctx.addIssue({ code: "custom", path: ["publishAt"], message: "Choose a time in the future" });
    }
  });

export const gameDeleteSchema = z.strictObject({ confirm: z.string().max(200) });
export const checkUrlSchema = z.strictObject({ url: z.string().trim().min(1, "URL is required").max(2000) });
export const activatePackageSchema = z.strictObject({ packageId: objectIdSchema });
export const slugCheckQuerySchema = z.object({
  slug: z.string().max(120),
  excludeId: objectIdSchema.optional().catch(undefined),
  type: z.enum(["game", "category", "tag", "collection", "page"]).default("game"),
});

/* ----------------------------- Taxonomy ----------------------------- */

export const categoryInputSchema = z.strictObject({
  name: requiredText(60, "Name"),
  slug: adminSlugSchema,
  description: trimmed(1000).default(""),
  icon: z
    .string()
    .trim()
    .max(40)
    .regex(/^[a-z0-9-]*$/, "Use an icon key like puzzle or arcade")
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  artwork: optImageUrl,
  visible: z.boolean().default(true),
  seo: seoSchema.default(emptySeo),
});
export type CategoryInput = z.infer<typeof categoryInputSchema>;

export const categoryDeleteSchema = z.strictObject({ reassignTo: objectIdSchema.nullable().optional() });
export const moveSchema = z.strictObject({ direction: z.enum(["up", "down"]) });

export const tagInputSchema = z.strictObject({
  name: requiredText(40, "Name"),
  slug: adminSlugSchema,
  visible: z.boolean().default(true),
});
export type TagInput = z.infer<typeof tagInputSchema>;

export const collectionInputSchema = z.strictObject({
  name: requiredText(80, "Name"),
  slug: adminSlugSchema,
  description: trimmed(1000).default(""),
  artwork: optImageUrl,
  visible: z.boolean().default(true),
  gameIds: z.array(objectIdSchema).max(100, "A collection can hold at most 100 games").default([]).refine((ids) => new Set(ids).size === ids.length, "Each game can only appear once"),
  seo: seoSchema.default(emptySeo),
});
export type CollectionInput = z.infer<typeof collectionInputSchema>;

/* ------------------------------ Content ----------------------------- */

export const homepageSectionSchema = z
  .strictObject({
    id: z.string().regex(/^[a-zA-Z0-9-]{8,64}$/, "Invalid section id"),
    type: z.enum(ADMIN_SECTION_TYPES),
    title: trimmed(80),
    subtitle: optText(160),
    visible: z.boolean(),
    limit: z.number().int().min(1, "At least 1").max(24, "At most 24"),
    gameIds: z.array(objectIdSchema).max(24).default([]),
    collectionId: objectIdSchema.nullable().default(null),
    bannerId: objectIdSchema.nullable().default(null),
    adPlacementKey: z.enum(AD_SLOT_KEYS).nullable().default(null),
    ctaLabel: optText(40),
    ctaHref: optSafeHref,
    display: z.enum(["row", "grid", "large"]).default("row"),
  })
  .superRefine((s, ctx) => {
    if (s.type !== "ad" && s.type !== "banner" && !s.title) ctx.addIssue({ code: "custom", path: ["title"], message: "Title is required" });
    if ((s.type === "hero" || s.type === "custom_games") && s.gameIds.length === 0)
      ctx.addIssue({ code: "custom", path: ["gameIds"], message: "Pick at least one game" });
    if (s.type === "collection" && !s.collectionId) ctx.addIssue({ code: "custom", path: ["collectionId"], message: "Choose a collection" });
    if (s.type === "banner" && !s.bannerId) ctx.addIssue({ code: "custom", path: ["bannerId"], message: "Choose a banner" });
    if (s.type === "ad" && !s.adPlacementKey) ctx.addIssue({ code: "custom", path: ["adPlacementKey"], message: "Choose an ad placement" });
    if (s.ctaLabel && !s.ctaHref) ctx.addIssue({ code: "custom", path: ["ctaHref"], message: "Add a link for the button" });
    if (s.ctaHref && !s.ctaLabel) ctx.addIssue({ code: "custom", path: ["ctaLabel"], message: "Add a label for the button" });
  });
export type HomepageSectionInput = z.infer<typeof homepageSectionSchema>;

export const homepageDraftSchema = z.strictObject({
  sections: z
    .array(homepageSectionSchema)
    .max(30, "At most 30 sections")
    .refine((s) => new Set(s.map((x) => x.id)).size === s.length, "Section ids must be unique"),
  note: optText(200),
});

export const homepageActionSchema = z
  .strictObject({
    action: z.enum(["publish", "schedule", "rollback", "cancel_schedule"]),
    publishAt: z.iso.datetime({ offset: true }).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.action === "schedule") {
      if (!v.publishAt) ctx.addIssue({ code: "custom", path: ["publishAt"], message: "Choose a date and time" });
      else if (new Date(v.publishAt).getTime() <= Date.now() + 30_000) ctx.addIssue({ code: "custom", path: ["publishAt"], message: "Choose a time in the future" });
    }
  });

export const bannerInputSchema = z
  .strictObject({
    name: requiredText(80, "Name"),
    kind: z.enum(["announcement", "promotion"]),
    message: requiredText(240, "Message"),
    linkLabel: optText(40),
    linkHref: optSafeHref,
    image: optImageUrl,
    active: z.boolean().default(false),
    startsAt: z.iso.datetime({ offset: true }).nullable().optional().transform((v) => v ?? null),
    endsAt: z.iso.datetime({ offset: true }).nullable().optional().transform((v) => v ?? null),
    dismissible: z.boolean().default(true),
  })
  .superRefine((b, ctx) => {
    if (b.startsAt && b.endsAt && new Date(b.endsAt) <= new Date(b.startsAt)) ctx.addIssue({ code: "custom", path: ["endsAt"], message: "End must be after start" });
    if (b.linkLabel && !b.linkHref) ctx.addIssue({ code: "custom", path: ["linkHref"], message: "Add a link for the label" });
    if (b.linkHref && !b.linkLabel) ctx.addIssue({ code: "custom", path: ["linkLabel"], message: "Add a label for the link" });
  });
export type BannerInput = z.infer<typeof bannerInputSchema>;

export const pageInputSchema = z.strictObject({
  title: requiredText(120, "Title"),
  slug: adminSlugSchema,
  body: z.string().max(100_000, "Page is too long").default(""),
  published: z.boolean().default(false),
  seo: seoSchema.default(emptySeo),
});
export type PageInput = z.infer<typeof pageInputSchema>;

export const navItemSchema = z.strictObject({ label: requiredText(40, "Label"), href: safeHrefSchema });
export const menuInputSchema = z.strictObject({ items: z.array(navItemSchema).max(20, "At most 20 links per menu") });
export const menuKeySchema = z.enum(MENU_KEYS);

export const adPlacementInputSchema = z
  .strictObject({
    name: requiredText(60, "Name"),
    enabled: z.boolean(),
    provider: z.enum(["house", "adsense"]),
    house: z
      .strictObject({
        imageUrl: z.string().trim().max(1000).refine(isImageUrl, "Use an uploaded image URL"),
        href: safeHrefSchema,
        alt: requiredText(120, "Alt text"),
      })
      .nullable()
      .default(null),
    adsense: z
      .strictObject({
        client: z.string().trim().regex(/^ca-pub-\d{10,20}$/, "Use your publisher id, e.g. ca-pub-1234567890123456"),
        slot: z.string().trim().regex(/^\d{6,20}$/, "Slot ids are numeric"),
        format: z.enum(["auto", "rectangle", "horizontal"]),
      })
      .nullable()
      .default(null),
    skipAfterSeconds: z.number().int().min(0, "Use 0 or more").max(30, "At most 30 seconds").default(5),
  })
  .superRefine((v, ctx) => {
    if (v.provider === "house" && !v.house) ctx.addIssue({ code: "custom", path: ["house"], message: "House ads need an image, link and alt text" });
    if (v.provider === "adsense" && !v.adsense) ctx.addIssue({ code: "custom", path: ["adsense"], message: "AdSense needs a client and slot" });
  });
export const adKeySchema = z.enum(AD_SLOT_KEYS);

export const mediaAltSchema = z.strictObject({ alt: requiredText(200, "Alt text") });
export const mediaListQuerySchema = z.object({
  q: z.string().trim().max(80).optional().catch(undefined),
  page: pageNum.catch(1),
  pageSize: pageSizeNum(36).catch(36),
});

/* ---------------------------- Moderation ---------------------------- */

export const reviewActionSchema = z.strictObject({ status: z.enum(["visible", "hidden"]) });
export const reportActionSchema = z.strictObject({
  status: z.enum(["resolved", "dismissed", "open"]),
  note: optText(1000),
});
export const leaderboardActionSchema = z.strictObject({ action: z.enum(["approve", "reject"]) });

/* ------------------------------ System ------------------------------ */

const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address"));

export const userCreateSchema = z.strictObject({
  name: requiredText(80, "Name"),
  email: emailSchema,
  roleId: objectIdSchema,
  isOwner: z.boolean().default(false),
  passwordMode: z.enum(["generate", "set"]),
  password: z.string().max(256).optional(),
});

export const userUpdateSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("disable") }),
  z.strictObject({ action: z.literal("enable") }),
  z.strictObject({ action: z.literal("role"), roleId: objectIdSchema }),
  z.strictObject({ action: z.literal("owner"), value: z.boolean() }),
  z.strictObject({ action: z.literal("reset_password") }),
  z.strictObject({ action: z.literal("profile"), name: requiredText(80, "Name") }),
]);

export const roleInputSchema = z.strictObject({
  key: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, "Key is required")
    .max(40)
    .regex(/^[a-z][a-z0-9_-]*$/, "Use lowercase letters, numbers, - and _"),
  name: requiredText(60, "Name"),
  description: trimmed(300).default(""),
  permissions: z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length).transform((p) => [...new Set(p)]),
});
export type RoleInput = z.infer<typeof roleInputSchema>;

const hostnameRe = /^(\*\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const securitySettingsSchema = z.strictObject({
  requireMfa: z.boolean(),
  jit: z.strictObject({
    maxMinutes: z.number().int().min(5, "At least 5 minutes").max(240, "At most 240 minutes"),
    requireApproval: z.boolean(),
  }),
  autoResponse: z.strictObject({ blockIps: z.boolean(), revokeSessionsOnHijack: z.boolean(), lockdownOnCritical: z.boolean() }),
});

export const settingsSchema = z.strictObject({
  brandName: requiredText(60, "Brand name"),
  tagline: trimmed(140),
  logoText: requiredText(40, "Logo text"),
  contactEmail: z
    .string()
    .trim()
    .max(254)
    .nullable()
    .optional()
    .transform((v) => (v ? v.toLowerCase() : null))
    .refine((v) => v === null || z.email().safeParse(v).success, "Enter a valid email address"),
  businessAddress: optText(300),
  social: z
    .array(z.strictObject({ label: requiredText(30, "Label"), href: optHttpsUrl.refine((v) => v !== null, "Use an absolute https:// URL").transform((v) => v ?? "") }))
    .max(12, "At most 12 links"),
  analytics: z.strictObject({
    consentMode: z.enum(["opt-in", "notice"]),
    historyRetentionDays: z.number().int().min(1, "At least 1 day").max(365, "At most 365 days"),
  }),
  embedAllowlist: z
    .array(z.string().trim().toLowerCase().max(253).regex(hostnameRe, "Use a hostname like games.example.com or *.example.com"))
    .max(50, "At most 50 hostnames")
    .transform((v) => [...new Set(v)]),
  ads: z.strictObject({ enabled: z.boolean() }),
  leaderboards: z.strictObject({ enabled: z.boolean() }),
  reviews: z.strictObject({ requireModeration: z.boolean() }),
  /** Security policy (lockdown is managed in the security center, not here). Omitted = unchanged. */
  security: securitySettingsSchema.optional(),
});
export type SettingsInput = z.infer<typeof settingsSchema>;

/* ------------------------------- JIT access ------------------------------- */

const totpCodeOpt = z.string().trim().regex(/^\d{3}\s?\d{3}$/, "Enter the 6-digit code").transform((v) => v.replace(/\s/g, "")).optional();

export const elevationRequestSchema = z.strictObject({
  permissions: z.array(z.enum(PRIVILEGED_PERMISSIONS)).min(1, "Choose at least one permission.").max(PRIVILEGED_PERMISSIONS.length).transform((p) => [...new Set(p)]),
  reason: z.string().trim().min(5, "Explain briefly why you need access.").max(300, "Use at most 300 characters."),
  minutes: z.number().int().min(5).max(240),
  password: z.string().min(1, "Enter your password.").max(256),
  code: totpCodeOpt,
});
export type ElevationRequestInput = z.infer<typeof elevationRequestSchema>;

export const grantDecisionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("approve") }),
  z.strictObject({ action: z.literal("deny"), note: z.string().trim().max(300).optional() }),
  z.strictObject({ action: z.literal("revoke"), note: z.string().trim().max(300).optional() }),
]);

export const grantListQuerySchema = z.strictObject({ scope: z.enum(["mine", "pending", "active"]).default("mine") });

export const seoDefaultsSchema = z.strictObject({
  titleTemplate: z
    .string()
    .trim()
    .min(1, "Template is required")
    .max(80)
    .refine((v) => v.includes("%s"), "Include %s where the page title goes"),
  description: requiredText(170, "Description"),
  ogImage: optImageUrl,
  googleSiteVerification: z
    .string()
    .trim()
    .max(100)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^[A-Za-z0-9_-]+$/.test(v), "Paste only the content value of the verification meta tag"),
});

export const seoEntityNoindexSchema = z.strictObject({
  type: z.enum(["game", "category", "collection", "page"]),
  id: objectIdSchema,
  noindex: z.boolean(),
});

/* --------------------------- Game editor ---------------------------- */

/**
 * Admin game create/edit body. (The contract names Backend's
 * `games/validation.ts#gameInputSchema`; it did not exist when Admin was built,
 * so this schema is the source of truth for admin writes — see PROGRESS.md.)
 */
export const gameEditSchema = z
  .strictObject({
    title: requiredText(80, "Title"),
    slug: adminSlugSchema,
    shortDescription: requiredText(160, "Short description"),
    description: z.string().max(10_000, "Use at most 10,000 characters").default(""),
    instructions: z.string().max(5_000, "Use at most 5,000 characters").default(""),
    controls: z.array(z.strictObject({ input: requiredText(60, "Input"), action: requiredText(120, "Action") })).max(20, "At most 20 controls").default([]),
    categoryId: objectIdSchema.nullable().default(null),
    tagIds: z.array(objectIdSchema).max(20, "At most 20 tags").default([]).transform((v) => [...new Set(v)]),
    devices: z.array(z.enum(["desktop", "mobile", "tablet"])).min(1, "Pick at least one device").max(3).transform((v) => [...new Set(v)]),
    orientation: z.enum(["any", "portrait", "landscape"]).default("any"),
    aspectRatio: z.string().trim().regex(/^\d{1,2}:\d{1,2}$/, "Use a ratio like 16:9"),
    minViewport: z.strictObject({ width: z.number().int().min(200).max(4000), height: z.number().int().min(200).max(4000) }),
    capabilities: z.strictObject({ restart: z.boolean(), mute: z.boolean(), save: z.boolean() }),
    scoring: z.strictObject({
      enabled: z.boolean(),
      maxScore: z.number().int().min(1).max(1_000_000_000),
      maxScorePerSecond: z.number().min(0.001).max(10_000_000),
      minDurationMs: z.number().int().min(0).max(24 * 3600 * 1000),
      lowerIsBetter: z.boolean(),
      replay: z.enum(["none", "2048-v1"]),
    }),
    achievements: z
      .array(
        z.strictObject({
          id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "Use lowercase letters, numbers and hyphens"),
          name: requiredText(60, "Name"),
          description: trimmed(200).default(""),
        }),
      )
      .max(50, "At most 50 achievements")
      .default([])
      .refine((a) => new Set(a.map((x) => x.id)).size === a.length, "Achievement ids must be unique"),
    source: z.strictObject({
      type: z.enum(["package", "embed", "hosted", "built-in"]),
      url: z.string().trim().max(2000).nullable().default(null).transform((v) => (v ? v : null)),
    }),
    images: z.strictObject({ thumbnail: optImageUrl, banner: optImageUrl, icon: optImageUrl }),
    flags: z.strictObject({ featured: z.boolean(), trending: z.boolean(), popular: z.boolean(), editorsPick: z.boolean() }),
    editorialPriority: z.number().int().min(-1000).max(1000),
    seo: seoSchema.default(emptySeo),
  })
  .superRefine((g, ctx) => {
    if ((g.source.type === "embed" || g.source.type === "hosted") && !g.source.url) ctx.addIssue({ code: "custom", path: ["source", "url"], message: "Embed and hosted games need a URL" });
  });
export type GameEditInput = z.infer<typeof gameEditSchema>;
