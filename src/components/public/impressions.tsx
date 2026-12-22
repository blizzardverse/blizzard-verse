"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { track } from "@/lib/client/analytics";

const seen = new Set<string>();

/**
 * Reports `game_impression` once per game per page load when at least half
 * of a card ([data-impression=<slug>]) is visible. Events are batched by the
 * analytics client and only sent when consent allows.
 */
export function ImpressionTracker({ list, children, className }: { list: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target;
          const slug = el instanceof HTMLElement ? el.dataset.impression : undefined;
          io.unobserve(el);
          if (!slug) continue;
          const key = `${location.pathname}|${list}|${slug}`;
          if (seen.has(key)) continue;
          seen.add(key);
          track("game_impression", { gameSlug: slug, props: { list } });
        }
      },
      { threshold: 0.5 },
    );
    root.querySelectorAll("[data-impression]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [list]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
