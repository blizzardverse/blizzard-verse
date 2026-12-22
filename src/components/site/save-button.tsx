"use client";
import { track } from "@/lib/client/analytics";
import { useIsFavorite } from "@/lib/client/hooks";
import { toggleFavorite } from "@/lib/client/storage";
import { Ico } from "./icons";
import { useNotice } from "./notice";

/** Puts a game on the visitor's own shelf (kept in this browser). */
export function SaveButton({ slug, title, className = "icon", label }: { slug: string; title: string; className?: string; label?: boolean }) {
  const on = useIsFavorite(slug);
  const say = useNotice();
  return (
    <button
      type="button"
      className={className}
      data-on={on}
      aria-pressed={on}
      aria-label={label ? undefined : on ? `Take ${title} off your shelf` : `Put ${title} on your shelf`}
      onClick={() => {
        const now = toggleFavorite({ id: slug, slug });
        track(now ? "favorite_added" : "favorite_removed", { gameSlug: slug });
        say({ icon: "heart", title: now ? `${title} is on your shelf` : `${title} is off your shelf` });
      }}
    >
      <Ico name="heart" filled={on} />
      {label ? (on ? "On your shelf" : "Save to shelf") : null}
    </button>
  );
}
