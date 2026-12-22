import "server-only";
import { cache } from "react";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { db, queryTimeout } from "@/server/db/client";
import { cols } from "@/server/db/collections";
import type { AdSlotKey, GameDoc, GameSourceType } from "@/server/models/types";
import { monetizationConfig } from "@/config/monetization";
import type { AdsMode, GameAdsManifest, H5GameEligibility } from "@/types/monetization";
import { getSiteSettings } from "@/server/services/settings";
import { logger } from "@/server/logger";

/**
 * Monetization settings (singleton document `monetization_settings/_id="monetization"`),
 * managed in Admin → Advertisements. Extends the legacy ad placement CMS without changing
 * its documents: per-slot device toggles, global H5 switches and per-game H5 eligibility.
 */
export const MONETIZATION_COLLECTION = "monetization_settings";

export interface PlacementDevices {
  desktop: boolean;
  mobile: boolean;
}

export interface GameH5Flags {
  interstitial: boolean;
  rewarded: boolean;
  /** Third-party games only: provider confirmed their own ad integration (informational; we still never run H5 for them). */
  providerApproved: boolean;
}

export interface MonetizationSettingsDoc {
  _id: "monetization";
  devices: Partial<Record<AdSlotKey, PlacementDevices>>;
  h5: { interstitial: boolean; rewarded: boolean };
  games: Record<string, GameH5Flags>;
  updatedAt: Date | null;
  updatedBy: ObjectId | null;
}

export const DEFAULT_DEVICES: PlacementDevices = { desktop: true, mobile: true };

export function defaultMonetizationSettings(): MonetizationSettingsDoc {
  return { _id: "monetization", devices: {}, h5: { interstitial: false, rewarded: false }, games: {}, updatedAt: null, updatedBy: null };
}

export async function monetizationCollection() {
  return (await db()).collection<MonetizationSettingsDoc>(MONETIZATION_COLLECTION);
}

/** Stored settings or safe defaults (everything H5 off). Uncached (admin). */
export async function readMonetizationSettings(): Promise<MonetizationSettingsDoc> {
  try {
    const doc = await (await monetizationCollection()).findOne({ _id: "monetization" }, { maxTimeMS: queryTimeout() });
    return doc ? { ...defaultMonetizationSettings(), ...doc } : defaultMonetizationSettings();
  } catch (err) {
    logger.warn("monetization_settings_unavailable", { error: err instanceof Error ? err.message : "unknown" });
    return defaultMonetizationSettings();
  }
}

/** Cached per request (public pages). */
export const getMonetizationSettings = cache(readMonetizationSettings);

/* --------------------------- manifest `ads` block --------------------------- */

export const manifestAdsSchema = z.object({
  interstitial: z.boolean().default(false),
  rewarded: z
    .array(z.object({ name: z.string().regex(/^[a-z0-9-]{1,40}$/), label: z.string().trim().min(1).max(80) }))
    .max(4)
    .default([]),
});

/** The `ads` declaration of a package manifest (raw manifest JSON), or null if absent/invalid. */
export function readManifestAds(rawManifest: Record<string, unknown> | null | undefined): GameAdsManifest | null {
  if (!rawManifest || !("ads" in rawManifest)) return null;
  const res = manifestAdsSchema.safeParse(rawManifest.ads);
  if (!res.success) return null;
  const seen = new Set<string>();
  return { interstitial: res.data.interstitial, rewarded: res.data.rewarded.filter((r) => (seen.has(r.name) ? false : (seen.add(r.name), true))) };
}

/* ------------------------------- eligibility ------------------------------- */

export interface EligibilityInput {
  h5Mode: AdsMode;
  publisherConfigured: boolean;
  adsMasterEnabled: boolean;
  sourceType: GameSourceType;
  manifest: GameAdsManifest | null;
  global: { interstitial: boolean; rewarded: boolean };
  game: GameH5Flags | undefined;
}

const NONE = (reason: string): H5GameEligibility => ({ interstitial: false, rewarded: [], reason });

/** Pure: manifest declaration ∧ admin approval ∧ env mode ∧ first-party package. */
export function computeH5Eligibility(i: EligibilityInput): H5GameEligibility {
  if (i.sourceType !== "package") {
    return NONE(
      i.game?.providerApproved
        ? "Third-party game: the provider runs its own ads inside its frame; BlizzardVerse only shows website-level placements."
        : "Third-party game (embed/hosted): cross-origin, no approved ad integration — website-level placements only.",
    );
  }
  if (!i.publisherConfigured) return NONE("NEXT_PUBLIC_ADSENSE_PUBLISHER_ID is not set.");
  if (i.h5Mode === "disabled") return NONE("H5 Games Ads are disabled (NEXT_PUBLIC_H5_GAMES_ADS).");
  if (i.h5Mode === "awaiting_approval") return NONE("Waiting for Google H5 Games Ads approval (NEXT_PUBLIC_H5_GAMES_ADS=awaiting_approval).");
  if (!i.adsMasterEnabled) return NONE("The site-wide ads switch is off (Admin → Settings).");
  if (!i.manifest) return NONE("The game's manifest declares no ad integration (no genuine level transitions or rewards).");
  const interstitial = i.manifest.interstitial && i.global.interstitial && i.game?.interstitial === true;
  const rewarded = i.global.rewarded && i.game?.rewarded === true ? i.manifest.rewarded : [];
  if (!interstitial && rewarded.length === 0) return NONE("Not enabled for this game by an admin.");
  return { interstitial, rewarded, reason: null };
}

/** Effective H5 eligibility for one (published) game, for the player. */
export async function getH5Eligibility(game: Pick<GameDoc, "_id" | "source">): Promise<H5GameEligibility> {
  const cfg = monetizationConfig();
  const [settings, site] = await Promise.all([getMonetizationSettings(), getSiteSettings()]);
  let manifest: GameAdsManifest | null = null;
  if (game.source.type === "package" && game.source.packageId) {
    const pkg = await (await cols.gamePackages()).findOne({ _id: game.source.packageId }, { projection: { manifest: 1 }, maxTimeMS: queryTimeout() });
    manifest = readManifestAds(pkg?.manifest ?? null);
  }
  return computeH5Eligibility({
    h5Mode: cfg.h5Mode,
    publisherConfigured: cfg.publisherId !== null,
    adsMasterEnabled: site.ads.enabled,
    sourceType: game.source.type,
    manifest,
    global: settings.h5,
    game: settings.games[game._id.toHexString()],
  });
}

/** Lookup by slug for public pages (published games only; never throws). */
export async function getH5EligibilityBySlug(slug: string): Promise<H5GameEligibility> {
  try {
    const { findPublishedGameDoc } = await import("@/server/services/games/public");
    const game = await findPublishedGameDoc(slug);
    return game ? await getH5Eligibility(game) : NONE("Game not found.");
  } catch (err) {
    logger.warn("h5_eligibility_failed", { error: err instanceof Error ? err.message : "unknown" });
    return NONE("Unavailable.");
  }
}
