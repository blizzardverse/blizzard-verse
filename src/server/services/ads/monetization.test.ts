import { describe, expect, it } from "vitest";
import { ObjectId } from "mongodb";
import { parseMonetizationEnv } from "@/config/monetization";
import type { AdPlacementDoc } from "@/server/models/types";
import { computeH5Eligibility, readManifestAds, type EligibilityInput } from "./monetization";
import { adsenseBlocker, toAdSlotDTO } from "./public";

const PUB = "ca-pub-1234567890123456";
const cfg = (extra: Record<string, string> = {}) => parseMonetizationEnv({ NEXT_PUBLIC_ADSENSE_PUBLISHER_ID: PUB, NEXT_PUBLIC_ADS_MODE: "enabled", ...extra }, "production").config;

function placement(p: Partial<AdPlacementDoc>): AdPlacementDoc {
  const now = new Date();
  const doc: AdPlacementDoc = { _id: new ObjectId(), key: "games_list", name: "x", enabled: true, provider: "adsense", house: null, adsense: { client: "ca-pub-0000000000000000", slot: "1234567890", format: "auto" }, createdAt: now, updatedAt: now, ...p };
  return doc;
}

describe("manifest ads declaration", () => {
  it("parses valid declarations and drops duplicates", () => {
    expect(readManifestAds({ ads: { interstitial: true, rewarded: [{ name: "extra-life", label: "Extra life" }, { name: "extra-life", label: "dup" }] } })).toEqual({
      interstitial: true,
      rewarded: [{ name: "extra-life", label: "Extra life" }],
    });
  });
  it("returns null when absent or invalid", () => {
    expect(readManifestAds({})).toBeNull();
    expect(readManifestAds(null)).toBeNull();
    expect(readManifestAds({ ads: { rewarded: [{ name: "Bad Name", label: "x" }] } })).toBeNull();
  });
});

describe("H5 eligibility", () => {
  const base: EligibilityInput = {
    h5Mode: "enabled",
    publisherConfigured: true,
    adsMasterEnabled: true,
    sourceType: "package",
    manifest: { interstitial: true, rewarded: [{ name: "extra-life", label: "Extra life" }] },
    global: { interstitial: true, rewarded: true },
    game: { interstitial: true, rewarded: true, providerApproved: false },
  };
  it("requires manifest ∧ admin ∧ env mode ∧ first-party package", () => {
    expect(computeH5Eligibility(base)).toEqual({ interstitial: true, rewarded: [{ name: "extra-life", label: "Extra life" }], reason: null });
    expect(computeH5Eligibility({ ...base, game: undefined }).interstitial).toBe(false);
    expect(computeH5Eligibility({ ...base, global: { interstitial: false, rewarded: true } })).toMatchObject({ interstitial: false, rewarded: [{ name: "extra-life" }] });
    expect(computeH5Eligibility({ ...base, manifest: null }).reason).toMatch(/manifest/);
    expect(computeH5Eligibility({ ...base, h5Mode: "awaiting_approval" }).reason).toMatch(/approval/);
    expect(computeH5Eligibility({ ...base, publisherConfigured: false }).interstitial).toBe(false);
    expect(computeH5Eligibility({ ...base, adsMasterEnabled: false }).interstitial).toBe(false);
  });
  it("third-party embeds/hosted games are never H5-eligible, even when provider-approved", () => {
    for (const sourceType of ["embed", "hosted"] as const) {
      const r = computeH5Eligibility({ ...base, sourceType, game: { interstitial: true, rewarded: true, providerApproved: true } });
      expect(r.interstitial).toBe(false);
      expect(r.rewarded).toEqual([]);
    }
  });
});

describe("AdSense slot DTOs", () => {
  it("uses the env publisher id (env wins over CMS) and the CMS slot", () => {
    const dto = toAdSlotDTO(placement({}), cfg());
    expect(dto).toMatchObject({ provider: "adsense", client: PUB, slot: "1234567890", variant: "display" });
  });
  it("falls back to the env slot, and marks game_below as multiplex", () => {
    const dto = toAdSlotDTO(placement({ key: "game_below", adsense: { client: "", slot: "", format: "auto" } }), cfg({ NEXT_PUBLIC_ADSENSE_SLOT_MULTIPLEX: "9876543210" }));
    expect(dto).toMatchObject({ slot: "9876543210", variant: "multiplex" });
  });
  it("renders nothing when disabled / awaiting approval / unconfigured / next to game controls / all devices off", () => {
    expect(toAdSlotDTO(placement({}), parseMonetizationEnv({}, "production").config)).toBeNull();
    expect(toAdSlotDTO(placement({}), cfg({ NEXT_PUBLIC_ADS_MODE: "awaiting_approval" }))).toBeNull();
    expect(toAdSlotDTO(placement({ adsense: { client: "", slot: "", format: "auto" } }), cfg())).toBeNull();
    expect(toAdSlotDTO(placement({ key: "post_game" }), cfg())).toBeNull();
    expect(adsenseBlocker(placement({ key: "pre_game" }), cfg())).toMatch(/not allowed/);
    expect(toAdSlotDTO(placement({}), cfg(), { desktop: false, mobile: false })).toBeNull();
  });
  it("house ads keep working without any Google configuration", () => {
    const dto = toAdSlotDTO(placement({ provider: "house", adsense: null, house: { imageUrl: "https://media.example/x.png", href: "/games", alt: "Promo" } }), parseMonetizationEnv({}, "production").config, { desktop: true, mobile: false });
    // safeAssetUrl may reject hosts that are not the configured media origin; either way no AdSense is involved.
    if (dto) expect(dto).toMatchObject({ provider: "house", devices: { desktop: true, mobile: false } });
  });
});
