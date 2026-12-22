"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { monetizationConfig } from "@/config/monetization";
import type { MonetizationConfig } from "@/types/monetization";
import { applyConsentFlags, loadAdSense, type AdsWindow, type LoadResult } from "@/lib/monetization/adsense";
import { adsLoadDecision, adsConsentStore, type AdsLoadDecision } from "@/lib/monetization/consent";
import { useStore, useHydrated } from "@/lib/client/hooks";

export type AdsStatus = "off" | "awaiting_consent" | "idle" | "loading" | "ready" | "blocked";

export interface MonetizationContextValue {
  config: MonetizationConfig;
  /** Website display/multiplex units may render (env enabled + site switch + consent + hydrated). */
  displayAllowed: boolean;
  /** H5 Games Ads may run (env h5 enabled + site switch + consent + hydrated). */
  h5Allowed: boolean;
  decision: AdsLoadDecision;
  status: AdsStatus;
  /** Load adsbygoogle.js once (shared singleton). Resolves "blocked" when not allowed. */
  ensureLoaded(): Promise<LoadResult>;
}

const OFF: AdsLoadDecision = { load: false, nonPersonalized: true, pauseRequests: false, reason: "off" };

const MonetizationContext = createContext<MonetizationContextValue | null>(null);

export function useMonetization(): MonetizationContextValue | null {
  return useContext(MonetizationContext);
}

/**
 * Site-wide ad state. Mount once in the public layout. Nothing is loaded
 * during SSR or before hydration; with ads off (env, site switch or consent)
 * no Google script is ever requested.
 */
export function MonetizationProvider({
  children,
  nonce,
  consentMode,
  siteAdsEnabled,
}: {
  children: ReactNode;
  nonce: string | undefined;
  consentMode: "opt-in" | "notice";
  siteAdsEnabled: boolean;
}) {
  const config = useMemo(() => monetizationConfig(), []);
  const hydrated = useHydrated();
  const consent = useStore(adsConsentStore);
  const [status, setStatus] = useState<AdsStatus>("idle");
  const loadedRef = useRef(false);

  const envAny = config.publisherId !== null && (config.adsMode === "enabled" || config.h5Mode === "enabled");
  const decision = useMemo(
    () => (hydrated && siteAdsEnabled && envAny ? adsLoadDecision({ consentMode, consent, source: config.consentSource }) : OFF),
    [hydrated, siteAdsEnabled, envAny, consentMode, consent, config.consentSource],
  );
  const displayAllowed = decision.load && config.adsMode === "enabled";
  const h5Allowed = decision.load && config.h5Mode === "enabled";

  const ensureLoaded = useCallback(async (): Promise<LoadResult> => {
    if (!decision.load || !config.publisherId) return "blocked";
    const r = await loadAdSense({
      publisherId: config.publisherId,
      nonce,
      decision,
      h5: config.h5Mode === "enabled" ? { frequencyHint: config.h5FrequencyHint, testMode: config.h5TestMode } : null,
    });
    loadedRef.current = r === "loaded";
    setStatus(r === "loaded" ? "ready" : "blocked");
    return r;
  }, [decision, config, nonce]);

  // Consent changes after load (e.g. personalized → non-personalized) update Google's flags.
  useEffect(() => {
    if (loadedRef.current && decision.load) applyConsentFlags(window as unknown as AdsWindow, decision);
  }, [decision]);

  // Auto ads (anchor / vignette are configured in the AdSense dashboard): load the page-level script.
  useEffect(() => {
    if (config.autoAds && displayAllowed) void Promise.resolve().then(ensureLoaded);
  }, [config.autoAds, displayAllowed, ensureLoaded]);

  const value = useMemo<MonetizationContextValue>(
    () => ({
      config,
      displayAllowed,
      h5Allowed,
      decision,
      status: !envAny || !siteAdsEnabled ? "off" : !decision.load ? "awaiting_consent" : status,
      ensureLoaded,
    }),
    [config, displayAllowed, h5Allowed, decision, envAny, siteAdsEnabled, status, ensureLoaded],
  );
  return <MonetizationContext.Provider value={value}>{children}</MonetizationContext.Provider>;
}
