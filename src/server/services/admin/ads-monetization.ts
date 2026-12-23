import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import type { AdSlotKey, GameSourceType, GameStatus } from "@/server/models/types";
import { ApiError } from "@/server/http/errors";
import { monetizationConfig, monetizationEnvIssues, PLACEMENTS, type EnvIssue } from "@/config/monetization";
import { AD_ANALYTICS_EVENTS, PLACEMENT_IDS, type AdAnalyticsEvent, type AdsMode, type GameAdsManifest, type H5GameEligibility, type PlacementId, type PlacementKind } from "@/types/monetization";
import { adsenseBlocker, adsenseSlotFor, AD_SLOT_KEYS, placementForSlot } from "@/server/services/ads/public";
import {
  computeH5Eligibility,
  DEFAULT_DEVICES,
  readMonetizationSettings,
  monetizationCollection,
  readManifestAds,
  type GameH5Flags,
  type PlacementDevices,
} from "@/server/services/ads/monetization";
import { getSiteSettings } from "@/server/services/settings";
import { AD_SLOT_INFO } from "./constants";
import { assertCan, auditAdmin, type AdminActor } from "./context";

export type PlacementStatus = "live" | "awaiting_approval" | "disabled" | "not_configured" | "adsense_dashboard";

export interface MonetizationAdminDTO {
  env: {
    adsMode: AdsMode;
    h5Mode: AdsMode;
    publisherId: string | null;
    h5TestMode: boolean;
    h5FrequencyHint: string;
    autoAds: boolean;
    consentSource: "site" | "google_cmp";
    isProduction: boolean;
  };
  envIssues: EnvIssue[];
  adsMasterEnabled: boolean;
  placements: { id: PlacementId; label: string; kind: PlacementKind; controlledIn: "site" | "adsense_dashboard"; description: string; status: PlacementStatus; detail: string }[];
  slots: { key: AdSlotKey; label: string; enabled: boolean; provider: "house" | "adsense"; devices: PlacementDevices; effectiveSlot: string | null; slotSource: "admin" | "env" | null; blocker: string | null }[];
  h5: { interstitial: boolean; rewarded: boolean };
  games: { id: string; slug: string; title: string; status: GameStatus; sourceType: GameSourceType; manifest: GameAdsManifest | null; flags: GameH5Flags; eligibility: H5GameEligibility }[];
  engagement: { name: AdAnalyticsEvent; count: number }[];
  updatedAt: string | null;
}

const NO_FLAGS: GameH5Flags = { interstitial: false, rewarded: false, providerApproved: false };

async function engagementCounts(days = 30): Promise<{ name: AdAnalyticsEvent; count: number }[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  try {
    const rows = await (await cols.analyticsDaily())
      .aggregate<{ _id: string; count: number }>([{ $match: { day: { $gte: since }, name: { $in: [...AD_ANALYTICS_EVENTS] } } }, { $group: { _id: "$name", count: { $sum: "$count" } } }], { maxTimeMS: queryTimeout() })
      .toArray();
    const by = new Map(rows.map((r) => [r._id, r.count]));
    return AD_ANALYTICS_EVENTS.map((name) => ({ name, count: by.get(name) ?? 0 }));
  } catch {
    return AD_ANALYTICS_EVENTS.map((name) => ({ name, count: 0 }));
  }
}

export async function getMonetizationAdmin(ctx: AdminActor): Promise<MonetizationAdminDTO> {
  assertCan(ctx, "ads.write");
  const cfg = monetizationConfig();
  const [settings, site, placements, games] = await Promise.all([
    readMonetizationSettings(),
    getSiteSettings(),
    (await cols.adPlacements()).find({}, { maxTimeMS: queryTimeout() }).limit(20).toArray(),
    (await cols.games())
      // Games that ship with the site declare their own breaks and follow the H5 setting alone.
      .find({ status: { $ne: "archived" }, "source.type": { $ne: "built-in" } }, { projection: { slug: 1, title: 1, status: 1, source: 1 }, maxTimeMS: queryTimeout() })
      .sort({ title: 1 })
      .limit(200)
      .toArray(),
  ]);
  const pkgIds = games.flatMap((g) => (g.source.type === "package" && g.source.packageId ? [g.source.packageId] : []));
  const pkgs = pkgIds.length
    ? await (await cols.gamePackages()).find({ _id: { $in: pkgIds } }, { projection: { manifest: 1 }, maxTimeMS: queryTimeout() }).toArray()
    : [];
  const manifestByPkg = new Map(pkgs.map((p) => [p._id.toHexString(), readManifestAds(p.manifest ?? null)]));
  const byKey = new Map(placements.map((p) => [p.key, p]));

  const slots = AD_SLOT_KEYS.map((key) => {
    const p = byKey.get(key);
    const doc = { key, adsense: p?.adsense ?? null };
    const effectiveSlot = p?.provider === "adsense" ? adsenseSlotFor(doc, cfg) : null;
    const adminSlot = p?.adsense?.slot && /^\d{6,20}$/.test(p.adsense.slot) ? p.adsense.slot : null;
    return {
      key,
      label: AD_SLOT_INFO[key].label,
      enabled: p?.enabled ?? false,
      provider: p?.provider ?? "house",
      devices: settings.devices[key] ?? DEFAULT_DEVICES,
      effectiveSlot,
      slotSource: effectiveSlot ? (adminSlot ? ("admin" as const) : ("env" as const)) : null,
      blocker: p?.provider === "adsense" ? adsenseBlocker(doc, cfg) : null,
    };
  });

  const gameRows = games.map((g) => {
    const id = g._id.toHexString();
    const manifest = g.source.type === "package" && g.source.packageId ? (manifestByPkg.get(g.source.packageId.toHexString()) ?? null) : null;
    const flags = settings.games[id] ?? NO_FLAGS;
    return {
      id,
      slug: g.slug,
      title: g.title,
      status: g.status,
      sourceType: g.source.type,
      manifest,
      flags,
      eligibility: computeH5Eligibility({ h5Mode: cfg.h5Mode, publisherConfigured: !!cfg.publisherId, adsMasterEnabled: site.ads.enabled, sourceType: g.source.type, manifest, global: settings.h5, game: flags }),
    };
  });

  const modeStatus = (m: AdsMode): PlacementStatus => (m === "enabled" ? "live" : m === "awaiting_approval" ? "awaiting_approval" : "disabled");
  const placementRows = PLACEMENT_IDS.map((id) => {
    const def = PLACEMENTS[id];
    let status: PlacementStatus;
    let detail: string;
    if (def.kind === "auto_ads") {
      status = "adsense_dashboard";
      detail = cfg.autoAds && cfg.adsMode === "enabled" ? "Page-level script loads on every page (consent permitting). Toggle this format in AdSense → Auto ads." : "Set NEXT_PUBLIC_ADSENSE_AUTO_ADS=on (and ads enabled) to load the page-level script on pages without ad units.";
    } else if (def.kind === "h5_interstitial" || def.kind === "h5_rewarded") {
      const globalOn = def.kind === "h5_interstitial" ? settings.h5.interstitial : settings.h5.rewarded;
      const games = gameRows.filter((g) => (def.kind === "h5_interstitial" ? g.eligibility.interstitial : g.eligibility.rewarded.length > 0)).length;
      status = !cfg.publisherId ? "not_configured" : !globalOn ? "disabled" : modeStatus(cfg.h5Mode);
      detail = `${games} game(s) eligible. ${cfg.h5TestMode && cfg.h5Mode === "enabled" ? "Test mode (data-adbreak-test=on)." : ""}`.trim();
    } else {
      const related = slots.filter((s) => placementForSlot(s.key) === id);
      const usable = related.filter((s) => s.enabled && s.provider === "adsense" && !s.blocker);
      status = !cfg.publisherId ? "not_configured" : !site.ads.enabled ? "disabled" : cfg.adsMode !== "enabled" ? modeStatus(cfg.adsMode) : usable.length ? "live" : "not_configured";
      detail = related.length ? `CMS slots: ${related.map((s) => s.label).join(", ")}.` : "";
    }
    return { id, label: def.label, kind: def.kind, controlledIn: def.controlledIn, description: def.description, status, detail };
  });

  return {
    env: {
      adsMode: cfg.adsMode,
      h5Mode: cfg.h5Mode,
      publisherId: cfg.publisherId,
      h5TestMode: cfg.h5TestMode,
      h5FrequencyHint: cfg.h5FrequencyHint,
      autoAds: cfg.autoAds,
      consentSource: cfg.consentSource,
      isProduction: cfg.isProduction,
    },
    envIssues: monetizationEnvIssues(process.env, process.env.NODE_ENV),
    adsMasterEnabled: site.ads.enabled,
    placements: placementRows,
    slots,
    h5: settings.h5,
    games: gameRows,
    engagement: await engagementCounts(),
    updatedAt: settings.updatedAt ? settings.updatedAt.toISOString() : null,
  };
}

const devicesSchema = z.strictObject({ desktop: z.boolean(), mobile: z.boolean() });

export const monetizationSaveSchema = z.strictObject({
  devices: z.partialRecord(z.enum(AD_SLOT_KEYS), devicesSchema).default({}),
  h5: z.strictObject({ interstitial: z.boolean(), rewarded: z.boolean() }),
  games: z
    .array(z.strictObject({ id: z.string().regex(/^[a-f0-9]{24}$/), interstitial: z.boolean(), rewarded: z.boolean(), providerApproved: z.boolean().default(false) }))
    .max(200)
    .default([]),
});

export async function saveMonetizationSettings(ctx: AdminActor, raw: unknown): Promise<MonetizationAdminDTO> {
  assertCan(ctx, "ads.write");
  const i = monetizationSaveSchema.parse(raw);
  const ids = i.games.map((g) => new ObjectId(g.id));
  const docs = ids.length ? await (await cols.games()).find({ _id: { $in: ids } }, { projection: { source: 1, title: 1 }, maxTimeMS: queryTimeout() }).toArray() : [];
  const byId = new Map(docs.map((d) => [d._id.toHexString(), d]));
  const pkgIds = docs.flatMap((d) => (d.source.type === "package" && d.source.packageId ? [d.source.packageId] : []));
  const pkgs = pkgIds.length ? await (await cols.gamePackages()).find({ _id: { $in: pkgIds } }, { projection: { manifest: 1 }, maxTimeMS: queryTimeout() }).toArray() : [];
  const manifests = new Map(pkgs.map((p) => [p._id.toHexString(), readManifestAds(p.manifest ?? null)]));

  const games: Record<string, GameH5Flags> = {};
  const fields: Record<string, string> = {};
  i.games.forEach((g, idx) => {
    const doc = byId.get(g.id);
    if (!doc) {
      fields[`games.${idx}.id`] = "Unknown game";
      return;
    }
    const manifest = doc.source.type === "package" && doc.source.packageId ? (manifests.get(doc.source.packageId.toHexString()) ?? null) : null;
    if (doc.source.type !== "package" && (g.interstitial || g.rewarded)) fields[`games.${idx}`] = `${doc.title}: third-party games can't use H5 ads from BlizzardVerse.`;
    if (g.interstitial && !manifest?.interstitial) fields[`games.${idx}.interstitial`] = `${doc.title}: the game doesn't declare level transitions for ads.`;
    if (g.rewarded && !manifest?.rewarded.length) fields[`games.${idx}.rewarded`] = `${doc.title}: the game doesn't declare a reward.`;
    games[g.id] = { interstitial: g.interstitial, rewarded: g.rewarded, providerApproved: doc.source.type !== "package" && g.providerApproved };
  });
  if (Object.keys(fields).length) throw new ApiError("validation_failed", "Some games can't be enabled for H5 ads.", fields);

  const devices: Partial<Record<AdSlotKey, PlacementDevices>> = {};
  for (const key of AD_SLOT_KEYS) {
    const d = i.devices[key];
    if (d) devices[key] = d;
  }
  const now = new Date();
  await (await monetizationCollection()).updateOne(
    { _id: "monetization" },
    { $set: { devices, h5: i.h5, games, updatedAt: now, updatedBy: ctx.user._id } },
    { upsert: true },
  );
  await auditAdmin(ctx, "ads.monetization.update", { type: "monetization_settings", id: "monetization" }, {
    h5Interstitial: i.h5.interstitial,
    h5Rewarded: i.h5.rewarded,
    gamesInterstitial: Object.values(games).filter((g) => g.interstitial).length,
    gamesRewarded: Object.values(games).filter((g) => g.rewarded).length,
    devices: Object.entries(devices)
      .map(([k, v]) => `${k}:${v.desktop ? "d" : ""}${v.mobile ? "m" : ""}`)
      .join(",")
      .slice(0, 200),
  });
  return getMonetizationAdmin(ctx);
}
