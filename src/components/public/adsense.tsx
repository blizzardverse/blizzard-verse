"use client";
import { AdUnit, type AdUnitVariant } from "@/components/monetization/ad-unit";

/**
 * AdSense unit. Thin wrapper over the monetization AdUnit, which:
 * - loads adsbygoogle.js ONCE per page (nonce'd, inserted after hydration and only
 *   when a unit/H5 break needs it — the lazy equivalent of next/script lazyOnload);
 * - requires ads consent (separate "ads" purpose, src/lib/monetization/consent.ts),
 *   NEXT_PUBLIC_ADS_MODE=enabled, the site-wide ads switch and a valid env publisher id;
 * - collapses when blocked or unfilled. No SRI is possible: Google serves a
 *   dynamic, frequently-changing loader (see docs/security/FRONTEND.md §8).
 */
export function AdsenseUnit({
  client,
  slot,
  format,
  variant = "display",
  devices,
  className,
}: {
  client: string;
  slot: string;
  format: "auto" | "rectangle" | "horizontal";
  variant?: AdUnitVariant;
  devices?: { desktop: boolean; mobile: boolean };
  className?: string;
}) {
  return <AdUnit client={client} slot={slot} format={format} variant={variant} devices={devices} className={className} />;
}
