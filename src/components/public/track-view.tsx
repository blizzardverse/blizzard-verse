"use client";
import { useEffect } from "react";
import { track, type AnalyticsEventName } from "@/lib/client/analytics";
import { safeJsonParse } from "@/lib/security/json";

/** Fires one analytics event when the page mounts (e.g. category_view, search_performed). */
export function TrackView({ name, gameSlug, categorySlug, props }: { name: AnalyticsEventName; gameSlug?: string; categorySlug?: string; props?: Record<string, string | number | boolean | null> }) {
  const key = JSON.stringify([name, gameSlug, categorySlug, props]);
  useEffect(() => {
    const [n, g, c, p] = safeJsonParse(key, { maxBytes: 16 * 1024, maxDepth: 4 }) as [AnalyticsEventName, string | undefined, string | undefined, Record<string, string | number | boolean | null> | undefined];
    track(n, { gameSlug: g ?? undefined, categorySlug: c ?? undefined, props: p ?? undefined });
  }, [key]);
  return null;
}
