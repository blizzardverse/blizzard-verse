"use client";
import { AdUnit } from "@/components/monetization/ad-unit";
import { useMonetization } from "@/components/monetization/monetization-provider";

export type AdPlace = "home" | "home-low" | "catalog" | "game-side" | "game-end";

/**
 * One clearly labelled ad, always between sections and never beside a play button. Takes no space
 * at all while ads are off, still waiting for consent, or not filled.
 */
export function AdBand({ place, tone }: { place: AdPlace; tone?: "ice" | "plain" }) {
  const m = useMonetization();
  if (!m?.displayAllowed || !m.config.publisherId) return null;
  const s = m.config.slots;
  const slot = place === "home" || place === "home-low" ? s.home : place === "catalog" ? s.catalog : place === "game-end" ? s.multiplex : s.sidebar;
  if (!slot) return null;
  return (
    <div className="ad-band" data-place={place} data-tone={tone}>
      <AdUnit client={m.config.publisherId} slot={slot} variant={place === "game-end" ? "multiplex" : "display"} format="auto" minHeight={place === "game-side" ? 250 : undefined} />
    </div>
  );
}
