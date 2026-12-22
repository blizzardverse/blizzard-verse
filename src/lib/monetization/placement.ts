/**
 * Pure placement rules for website ads (unit-tested).
 */
import type { AdSlotDTO, HomeSectionDTO } from "@/types/dto";

type AdSection = Extract<HomeSectionDTO, { type: "ad" }>;

/**
 * Homepage: keep the builder's "Ad" sections (admins place them), but never as the
 * first section, never two ads in a row and at most `max` ads. If the builder has no
 * ad section, insert the Home — middle slot once after the second content section
 * (e.g. between featured and popular games) when the page is long enough.
 */
export function placeHomeAds(sections: HomeSectionDTO[], fallback: AdSlotDTO | null, max = 2): HomeSectionDTO[] {
  const out: HomeSectionDTO[] = [];
  let ads = 0;
  for (const s of sections) {
    if (s.type === "ad") {
      const prev = out[out.length - 1];
      if (!prev || prev.type === "ad" || ads >= max) continue;
      ads++;
    }
    out.push(s);
  }
  while (out.length && out[out.length - 1]?.type === "ad") {
    out.pop(); // never end the page with an ad
    ads--;
  }
  if (ads === 0 && fallback) {
    const content = out.map((s, i) => ({ s, i })).filter(({ s }) => s.type !== "hero" && s.type !== "ad");
    const anchor = content[1];
    if (anchor && content.length >= 3) {
      const ad: AdSection = { id: "auto-home-ad", type: "ad", title: "", ad: fallback };
      out.splice(anchor.i + 1, 0, ad);
    }
  }
  return out;
}

/** Catalog: one ad after the first `rows` rows (≥ 12 cards), never after every card. */
export const CATALOG_AD_AFTER_CARDS = 12;
