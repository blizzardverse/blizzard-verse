import { describe, expect, it } from "vitest";
import type { AdSlotDTO, HomeSectionDTO } from "@/types/dto";
import { placeHomeAds } from "./placement";

const ad: AdSlotDTO = { key: "home_mid", provider: "adsense", client: "ca-pub-1234567890123456", slot: "1234567", format: "auto", skipAfterSeconds: 0 };
const games = (id: string): HomeSectionDTO => ({ id, type: "trending", title: id, subtitle: null, display: "row", games: [], ctaLabel: null, ctaHref: null });
const adSec = (id: string): HomeSectionDTO => ({ id, type: "ad", title: "", ad });
const types = (s: HomeSectionDTO[]) => s.map((x) => (x.type === "ad" ? "AD" : x.id));

describe("homepage ad placement", () => {
  it("keeps builder ads but never first, adjacent, last or above the cap", () => {
    const out = placeHomeAds([adSec("a0"), games("g1"), adSec("a1"), adSec("a2"), games("g2"), adSec("a3"), games("g3"), adSec("a4"), games("g4"), adSec("a5")], null);
    expect(types(out)).toEqual(["g1", "AD", "g2", "AD", "g3", "g4"]);
  });
  it("inserts one fallback ad between the second and third content sections", () => {
    expect(types(placeHomeAds([games("g1"), games("g2"), games("g3")], ad))).toEqual(["g1", "g2", "AD", "g3"]);
  });
  it("no fallback on short pages or without a slot", () => {
    expect(types(placeHomeAds([games("g1"), games("g2")], ad))).toEqual(["g1", "g2"]);
    expect(types(placeHomeAds([games("g1"), games("g2"), games("g3")], null))).toEqual(["g1", "g2", "g3"]);
  });
});
