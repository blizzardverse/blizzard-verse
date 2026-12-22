"use client";
import { startTransition, useState, ViewTransition } from "react";
import type { CategorySlug } from "@/content/types";
import { Globe, type GlobeGame } from "./globe";

export type ShelfGame = GlobeGame & { category: CategorySlug; fresh: boolean };

/** Every game as a globe standing in the snow, with one row of filters. */
export function Shelf({ games, moods, fold }: { games: ShelfGame[]; moods: { slug: CategorySlug; name: string }[]; fold?: number }) {
  const [mood, setMood] = useState<CategorySlug | "all">("all");
  const [open, setOpen] = useState(!fold);
  const list = mood === "all" ? games : games.filter((g) => g.category === mood);
  const pick = (m: CategorySlug | "all") => startTransition(() => setMood(m));
  return (
    <>
      <div className="moods" role="group" aria-label="Filter games">
        <button type="button" aria-pressed={mood === "all"} onClick={() => pick("all")}>Everything</button>
        {moods.map((m) => <button key={m.slug} type="button" aria-pressed={mood === m.slug} onClick={() => pick(m.slug)}>{m.name}</button>)}
      </div>
      <p className="vh" role="status">{list.length} games shown</p>
      <ViewTransition default="page">
        <ul className="shelf" data-folded={!open && mood === "all"} style={{ "--fold": fold } as React.CSSProperties}>
          {list.map((g, i) => <li key={g.slug}><Globe game={g} eager={i < 6} tag={g.fresh ? "New" : undefined} /></li>)}
        </ul>
      </ViewTransition>
      {!open && mood === "all" && fold && games.length > fold ? (
        <div className="shelf-more"><button type="button" className="btn snow" onClick={() => setOpen(true)}>Show all {games.length} games</button></div>
      ) : null}
    </>
  );
}
