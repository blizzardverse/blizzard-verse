import "server-only";
import { cache } from "react";
import { env } from "@/config/env";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { ObjectId } from "mongodb";
import type { BannerDoc, NavItem, NavigationMenuDoc, SecuritySettings, SiteSettings } from "@/server/models/types";
import { isSafeHref } from "@/server/security/url-safety";
import type { BannerDTO, NavItemDTO, PublicSiteDTO } from "@/types/dto";
import { hex, safeAssetUrl } from "./shared/mappers";

export const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  requireMfa: true,
  jit: { maxMinutes: 30, requireApproval: false },
  lockdown: { enabled: false, reason: null, since: null, by: null },
  autoResponse: { blockIps: true, revokeSessionsOnHijack: true, lockdownOnCritical: false },
};

const bool = (v: unknown, fallback: boolean): boolean => (typeof v === "boolean" ? v : fallback);

/** Merges a stored security block over the defaults, accepting only well-typed values (never trusts shape). */
export function mergeSecuritySettings(stored: unknown): SecuritySettings {
  const d = DEFAULT_SECURITY_SETTINGS;
  const s = (typeof stored === "object" && stored !== null ? stored : {}) as Record<string, unknown>;
  const obj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const jit = obj(s.jit);
  const lock = obj(s.lockdown);
  const auto = obj(s.autoResponse);
  const max = typeof jit.maxMinutes === "number" && Number.isFinite(jit.maxMinutes) ? Math.min(240, Math.max(5, Math.trunc(jit.maxMinutes))) : d.jit.maxMinutes;
  return {
    requireMfa: bool(s.requireMfa, d.requireMfa),
    jit: { maxMinutes: max, requireApproval: bool(jit.requireApproval, d.jit.requireApproval) },
    lockdown: {
      enabled: bool(lock.enabled, false),
      reason: typeof lock.reason === "string" ? lock.reason.slice(0, 300) : null,
      since: lock.since instanceof Date ? lock.since : null,
      by: lock.by instanceof ObjectId ? lock.by : null,
    },
    autoResponse: {
      blockIps: bool(auto.blockIps, d.autoResponse.blockIps),
      revokeSessionsOnHijack: bool(auto.revokeSessionsOnHijack, d.autoResponse.revokeSessionsOnHijack),
      lockdownOnCritical: bool(auto.lockdownOnCritical, d.autoResponse.lockdownOnCritical),
    },
  };
}

export const DEFAULT_SETTINGS: SiteSettings = {
  brandName: "BlizzardVerse",
  tagline: "Free browser games, instantly playable.",
  logoText: "BlizzardVerse",
  contactEmail: null,
  businessAddress: null,
  social: [],
  defaultSeo: {
    titleTemplate: "%s · BlizzardVerse",
    description: "Play free HTML5 browser games on BlizzardVerse — puzzle, action, racing, strategy and arcade games that run instantly on desktop and mobile.",
    ogImage: null,
  },
  analytics: { consentMode: "opt-in", historyRetentionDays: 30 },
  embedAllowlist: [],
  ads: { enabled: false },
  leaderboards: { enabled: true },
  reviews: { requireModeration: false },
  googleSiteVerification: null,
  security: DEFAULT_SECURITY_SETTINGS,
};

/** Merges a stored (possibly partial / older-shape) settings value over the defaults. */
export function mergeSettings(stored: Partial<SiteSettings> | null | undefined): SiteSettings {
  const s = stored ?? {};
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    social: Array.isArray(s.social) ? s.social : DEFAULT_SETTINGS.social,
    defaultSeo: { ...DEFAULT_SETTINGS.defaultSeo, ...(s.defaultSeo ?? {}) },
    analytics: { ...DEFAULT_SETTINGS.analytics, ...(s.analytics ?? {}) },
    embedAllowlist: Array.isArray(s.embedAllowlist) ? s.embedAllowlist : DEFAULT_SETTINGS.embedAllowlist,
    ads: { ...DEFAULT_SETTINGS.ads, ...(s.ads ?? {}) },
    leaderboards: { ...DEFAULT_SETTINGS.leaderboards, ...(s.leaderboards ?? {}) },
    reviews: { ...DEFAULT_SETTINGS.reviews, ...(s.reviews ?? {}) },
    security: mergeSecuritySettings(s.security),
  };
}

/** Site settings (defaults if none stored). Deduplicated per request. */
export const getSiteSettings = cache(async (): Promise<SiteSettings> => {
  const doc = await (await cols.settings()).findOne({ key: "site" }, { maxTimeMS: queryTimeout() });
  return mergeSettings(doc?.value);
});

function navItems(items: NavItem[] | undefined): NavItemDTO[] {
  return (items ?? [])
    .filter((i) => typeof i.label === "string" && typeof i.href === "string" && isSafeHref(i.href))
    .slice(0, 30)
    .map((i) => ({ label: i.label, href: i.href }));
}

export function toBannerDTO(b: BannerDoc): BannerDTO {
  const href = b.linkHref && isSafeHref(b.linkHref) ? b.linkHref : null;
  return {
    id: hex(b._id),
    kind: b.kind,
    message: b.message,
    linkLabel: href ? (b.linkLabel ?? null) : null,
    linkHref: href,
    image: safeAssetUrl(b.image),
    dismissible: b.dismissible,
  };
}

/** Filter for banners that are active and inside their (optional) schedule window. */
export function activeBannerFilter(now: Date) {
  return {
    active: true,
    $and: [
      { $or: [{ startsAt: null }, { startsAt: { $exists: false } }, { startsAt: { $lte: now } }] },
      { $or: [{ endsAt: null }, { endsAt: { $exists: false } }, { endsAt: { $gt: now } }] },
    ],
  };
}

export const getPublicSite = cache(async (): Promise<PublicSiteDTO> => {
  const [settings, menuDocs, banner] = await Promise.all([
    getSiteSettings(),
    cols.menus().then((c) => c.find({}, { maxTimeMS: queryTimeout() }).limit(10).toArray()),
    cols.banners().then((c) =>
      c.findOne({ kind: "announcement", ...activeBannerFilter(new Date()) }, { sort: { updatedAt: -1 }, maxTimeMS: queryTimeout() }),
    ),
  ]);
  const menu = (key: NavigationMenuDoc["key"]) => navItems(menuDocs.find((m) => m.key === key)?.items);
  return {
    brandName: settings.brandName,
    tagline: settings.tagline,
    logoText: settings.logoText,
    contactEmail: settings.contactEmail ?? null,
    businessAddress: settings.businessAddress ?? null,
    social: navItems(settings.social),
    defaultSeo: {
      titleTemplate: settings.defaultSeo.titleTemplate,
      description: settings.defaultSeo.description,
      ogImage: safeAssetUrl(settings.defaultSeo.ogImage),
    },
    analyticsConsentMode: settings.analytics.consentMode,
    historyRetentionDays: settings.analytics.historyRetentionDays,
    adsEnabled: settings.ads.enabled,
    leaderboardsEnabled: settings.leaderboards.enabled,
    googleSiteVerification: settings.googleSiteVerification ?? env().GOOGLE_SITE_VERIFICATION ?? null,
    menus: {
      header: menu("header"),
      footerPrimary: menu("footer_primary"),
      footerSecondary: menu("footer_secondary"),
      footerLegal: menu("footer_legal"),
    },
    announcement: banner ? toBannerDTO(banner) : null,
  };
});
