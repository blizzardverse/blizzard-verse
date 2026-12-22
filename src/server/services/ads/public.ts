import "server-only";
import { cache } from "react";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import type { AdPlacementDoc, AdSlotKey } from "@/server/models/types";
import { isSafeHref } from "@/server/security/url-safety";
import type { AdSlotDTO, AdSlotKeyDTO } from "@/types/dto";
import { getSiteSettings } from "@/server/services/settings";
import { safeAssetUrl } from "@/server/services/shared/mappers";
import { env } from "@/config/env";
import { envSlotFor, monetizationConfig, PUBLISHER_ID_RE, SLOT_ID_RE } from "@/config/monetization";
import type { MonetizationConfig } from "@/types/monetization";
import { DEFAULT_DEVICES, getMonetizationSettings, type PlacementDevices } from "./monetization";

export const AD_SLOT_KEYS = ["home_top", "home_mid", "games_list", "game_sidebar", "game_below", "pre_game", "post_game"] as const satisfies readonly AdSlotKeyDTO[];

/**
 * AdSense is never allowed where it would sit inside or right next to the game
 * viewport and its controls (pre-roll box, game-over panel): AdSense placement
 * policy (no ads adjacent to game controls / encouraging accidental clicks).
 * These keys stay available for house creatives only.
 */
export const ADSENSE_FORBIDDEN_SLOTS: readonly AdSlotKey[] = ["pre_game", "post_game"];

/** Which monetization placement (and env slot) a legacy CMS slot maps to. */
export function placementForSlot(key: AdSlotKey): "homeBetweenSections" | "catalogBetweenRows" | "gameInfoMultiplex" | "sidebar" | null {
  switch (key) {
    case "home_top":
    case "home_mid":
      return "homeBetweenSections";
    case "games_list":
      return "catalogBetweenRows";
    case "game_below":
      return "gameInfoMultiplex";
    case "game_sidebar":
      return "sidebar";
    default:
      return null;
  }
}

/** Effective AdSense ad unit for a slot: admin slot id, else the env slot id for its placement. */
export function adsenseSlotFor(p: Pick<AdPlacementDoc, "key" | "adsense">, cfg: MonetizationConfig): string | null {
  const admin = p.adsense?.slot?.trim() ?? "";
  if (SLOT_ID_RE.test(admin)) return admin;
  const placement = placementForSlot(p.key);
  return placement ? envSlotFor(cfg, placement) : null;
}

/** Why an AdSense placement can't run, or null when it can. */
export function adsenseBlocker(p: Pick<AdPlacementDoc, "key" | "adsense">, cfg: MonetizationConfig): string | null {
  if (ADSENSE_FORBIDDEN_SLOTS.includes(p.key)) return "AdSense is not allowed next to the game viewport/controls (house ads only).";
  if (!cfg.publisherId || !PUBLISHER_ID_RE.test(cfg.publisherId)) return "NEXT_PUBLIC_ADSENSE_PUBLISHER_ID is not set.";
  if (cfg.adsMode === "disabled") return "Ads are disabled (NEXT_PUBLIC_ADS_MODE=disabled).";
  if (cfg.adsMode === "awaiting_approval") return "Waiting for AdSense site approval (NEXT_PUBLIC_ADS_MODE=awaiting_approval).";
  if (!adsenseSlotFor(p, cfg)) return "No ad unit (slot) id: set it here or in the placement's NEXT_PUBLIC_ADSENSE_SLOT_* variable.";
  return null;
}

/** Allow-listed DTO, or null when the placement is misconfigured (never render half-valid ads). */
export function toAdSlotDTO(p: AdPlacementDoc, cfg: MonetizationConfig = monetizationConfig(), devices: PlacementDevices = DEFAULT_DEVICES): AdSlotDTO | null {
  if (!devices.desktop && !devices.mobile) return null;
  const skipAfterSeconds = Math.min(30, Math.max(0, Math.trunc(p.skipAfterSeconds ?? 0)));
  if (p.provider === "house") {
    const h = p.house;
    if (!h) return null;
    const imageUrl = safeAssetUrl(h.imageUrl);
    if (!imageUrl || !isSafeHref(h.href)) return null;
    return { key: p.key, provider: "house", imageUrl, href: h.href, alt: h.alt ?? "", skipAfterSeconds, devices };
  }
  if (p.provider === "adsense") {
    if (adsenseBlocker(p, cfg)) return null;
    const slot = adsenseSlotFor(p, cfg);
    const client = cfg.publisherId;
    if (!slot || !client) return null;
    const multiplex = p.key === "game_below";
    const a = p.adsense;
    const format = a?.format === "rectangle" || a?.format === "horizontal" ? a.format : "auto";
    return { key: p.key, provider: "adsense", client, slot, format, skipAfterSeconds, devices, variant: multiplex ? "multiplex" : "display" };
  }
  return null;
}

/** Enabled, valid ad slots. Empty when ads are globally disabled in settings. */
export const getAdSlots = cache(async (): Promise<Partial<Record<AdSlotKeyDTO, AdSlotDTO>>> => {
  const settings = await getSiteSettings();
  if (!settings.ads.enabled) return {};
  const [placements, monetization] = await Promise.all([
    (await cols.adPlacements()).find({ enabled: true }, { maxTimeMS: queryTimeout() }).limit(20).toArray(),
    getMonetizationSettings(),
  ]);
  const cfg = monetizationConfig();
  const out: Partial<Record<AdSlotKeyDTO, AdSlotDTO>> = {};
  for (const p of placements) {
    if (!(AD_SLOT_KEYS as readonly string[]).includes(p.key)) continue;
    const dto = toAdSlotDTO(p, cfg, monetization.devices[p.key] ?? DEFAULT_DEVICES);
    if (dto) out[p.key] = dto;
  }
  // Development only: mark every page ad position that has no live ad yet (localhost never gets
  // real AdSense fills), so the layout can be checked. Never runs on staging or production.
  if (env().APP_ENV === "development") {
    for (const key of AD_SLOT_KEYS) {
      if (out[key] || ADSENSE_FORBIDDEN_SLOTS.includes(key)) continue;
      const p = placements.find((x) => x.key === key);
      const reason = !p ? "Placement disabled in Admin → Ads" : p.provider === "adsense" ? (adsenseBlocker(p, cfg) ?? "Waiting for Google") : "House ad incomplete";
      out[key] = { key, provider: "preview", skipAfterSeconds: 0, reason };
    }
  }
  return out;
});
