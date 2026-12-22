/**
 * Ads consent: a purpose separate from first-party analytics consent.
 *
 * - "personalized": the visitor allowed personalized ads.
 * - "non_personalized": ads may load, but every request is non-personalized
 *   (`adsbygoogle.requestNonPersonalizedAds = 1`, documented by Google).
 * - null: not decided yet.
 *
 * Loading rules (`adsLoadDecision`):
 * - consentSource "google_cmp": Google's own certified CMP (AdSense → Privacy &
 *   messaging) collects consent for EEA/UK/CH visitors. We load the script with
 *   `pauseAdRequests = 1` until the visitor has made OUR choice too, so no ad
 *   request leaves before a decision; the CMP's TCF signal then governs
 *   personalization on Google's side.
 * - consentSource "site" (default): opt-in mode → nothing loads until the
 *   visitor chooses; notice mode → non-personalized ads until they choose.
 *
 * Honest limitation: this banner is NOT a Google-certified CMP. For traffic
 * from the EEA, the UK and Switzerland Google requires a certified CMP —
 * enable Google's "Privacy & messaging" European regulations message
 * (see docs/MONETIZATION_SETUP.md §9) and set NEXT_PUBLIC_ADS_CONSENT_SOURCE=google_cmp.
 */
import { createStore, type Store } from "@/lib/client/storage";

export type AdsConsentValue = "personalized" | "non_personalized";
export type AdsConsentState = { value: AdsConsentValue; at: number } | null;
export type ConsentSource = "site" | "google_cmp";

export function parseAdsConsent(v: unknown): AdsConsentState {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const at = o.at;
  if ((o.value === "personalized" || o.value === "non_personalized") && typeof at === "number" && Number.isFinite(at)) return { value: o.value, at };
  return null;
}

export const adsConsentStore: Store<AdsConsentState> = createStore<AdsConsentState>("consent-ads", parseAdsConsent, null);

export function setAdsConsent(value: AdsConsentValue, now = Date.now()): void {
  adsConsentStore.set({ value, at: now });
}

export interface AdsLoadDecision {
  /** May the AdSense script be inserted at all? */
  load: boolean;
  /** Set adsbygoogle.requestNonPersonalizedAds = 1. */
  nonPersonalized: boolean;
  /** Set adsbygoogle.pauseAdRequests = 1 (script loaded so a CMP can run, but no ad requests yet). */
  pauseRequests: boolean;
  reason: string | null;
}

export function adsLoadDecision(opts: { consentMode: "opt-in" | "notice"; consent: AdsConsentState; source: ConsentSource }): AdsLoadDecision {
  const { consentMode, consent, source } = opts;
  if (source === "google_cmp") {
    return { load: true, nonPersonalized: consent?.value === "non_personalized", pauseRequests: consent === null, reason: consent === null ? "awaiting_choice" : null };
  }
  if (consent) return { load: true, nonPersonalized: consent.value !== "personalized", pauseRequests: false, reason: null };
  if (consentMode === "notice") return { load: true, nonPersonalized: true, pauseRequests: false, reason: null };
  return { load: false, nonPersonalized: true, pauseRequests: false, reason: "awaiting_choice" };
}

