"use client";
/** Dev-only helpers for /motion-lab (never imported by public pages). */
import { useState } from "react";
import { useHydrated, usePrefs } from "@/lib/client/hooks";
import { prefsStore } from "@/lib/client/storage";
import { Icon } from "@/components/ui/icons";
import { buttonClasses } from "@/components/ui/button";
import { sparkBurst } from "./spark-burst";
import { useMotionAllowed } from "./use-motion";

/** Mirrors the site preference onto <html data-motion>, like SiteConfigProvider does on public pages. */
export function SiteMotionToggle() {
  const prefs = usePrefs();
  const allowed = useMotionAllowed();
  const hydrated = useHydrated();
  const reduce = prefs.motion === "reduce";
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
      <button
        type="button"
        aria-pressed={reduce}
        data-testid="site-motion-toggle"
        className={buttonClasses("quiet", "sm")}
        onClick={() => {
          const next = reduce ? "system" : "reduce";
          prefsStore.update((p) => ({ ...p, motion: next }));
          if (next === "reduce") document.documentElement.dataset.motion = "reduce";
          else delete document.documentElement.dataset.motion;
        }}
      >
        {reduce ? "Site motion: reduced" : "Site motion: follow system"}
      </button>
      <span data-testid="motion-state" data-hydrated={hydrated ? "true" : "false"}>{allowed ? "Motion on" : "Motion off"}</span>
    </div>
  );
}

/** The real FavoriteButton pattern, with the spark on "add" only. */
export function SparkFavoriteDemo() {
  const [fav, setFav] = useState(false);
  return (
    <button
      type="button"
      aria-pressed={fav}
      data-testid="spark-favorite"
      className={buttonClasses("quiet", "md", fav ? "text-ember" : undefined)}
      onClick={(e) => {
        const next = !fav;
        setFav(next);
        if (next) sparkBurst(e.currentTarget);
      }}
    >
      <Icon name={fav ? "heart-filled" : "heart"} size={18} />
      {fav ? "Favorited" : "Favorite"}
    </button>
  );
}
