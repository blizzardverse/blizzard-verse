"use client";
import { useEffect, type ReactNode } from "react";
import { configureAnalytics } from "@/lib/client/analytics";
import { usePrefs } from "@/lib/client/hooks";
import { NoticeProvider } from "./notice";

/** Client-side setup shared by every public page. */
export function SiteProvider({ consentMode, services, children }: { consentMode: "opt-in" | "notice"; services: boolean; children: ReactNode }) {
  const prefs = usePrefs();
  useEffect(() => configureAnalytics({ consentMode, enabled: services }), [consentMode, services]);
  useEffect(() => {
    const d = document.documentElement;
    if (prefs.motion === "reduce") d.dataset.motion = "reduce";
    else delete d.dataset.motion;
  }, [prefs.motion]);
  return <NoticeProvider>{children}</NoticeProvider>;
}
