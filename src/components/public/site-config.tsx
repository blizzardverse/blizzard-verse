"use client";
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { ToastProvider } from "@/components/ui/toast";
import { configureAnalytics } from "@/lib/client/analytics";
import { usePrefs } from "@/lib/client/hooks";

export interface ClientSiteConfig {
  brandName: string;
  consentMode: "opt-in" | "notice";
  historyRetentionDays: number;
  adsEnabled: boolean;
  leaderboardsEnabled: boolean;
  /** Per-request CSP nonce for next/script tags rendered by client components. */
  nonce: string | undefined;
}

const SiteConfigContext = createContext<ClientSiteConfig>({
  brandName: "BlizzardVerse",
  consentMode: "opt-in",
  historyRetentionDays: 90,
  adsEnabled: false,
  leaderboardsEnabled: true,
  nonce: undefined,
});

export function useSiteConfig(): ClientSiteConfig {
  return useContext(SiteConfigContext);
}

export function SiteConfigProvider({ config, children }: { config: ClientSiteConfig; children: ReactNode }) {
  const prefs = usePrefs();

  useEffect(() => {
    configureAnalytics({ consentMode: config.consentMode });
  }, [config.consentMode]);

  // Site-level reduced-motion preference (in addition to the OS setting).
  useEffect(() => {
    const root = document.documentElement;
    if (prefs.motion === "reduce") root.dataset.motion = "reduce";
    else delete root.dataset.motion;
  }, [prefs.motion]);

  return (
    <SiteConfigContext.Provider value={config}>
      <ToastProvider>{children}</ToastProvider>
    </SiteConfigContext.Provider>
  );
}
