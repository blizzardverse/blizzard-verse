"use client";
import { useSearchParams } from "next/navigation";
import { startTransition, useMemo, useState, ViewTransition, type ReactNode } from "react";
import type { CategorySlug } from "@/content/types";
import { searchGames, type SearchEntry } from "@/content/search";
import { Globe } from "./globe";
import { Ico } from "./icons";
import type { ShelfGame } from "./shelf";

type Sort = "shelf" | "new" | "name";
const SORTS: { id: Sort; name: string }[] = [{ id: "shelf", name: "Our order" }, { id: "new", name: "Newest" }, { id: "name", name: "A to Z" }];

/** The full catalogue: type, filter, sort. All in the page, so it answers as fast as you type. */
export function Finder({ games, moods, index, ad, start }: { games: (ShelfGame & { released: string })[]; moods: { slug: CategorySlug; name: string }[]; index: SearchEntry[]; ad?: ReactNode; start?: { mood?: CategorySlug; q?: string } }) {
  const [q, setQ] = useState(start?.q ?? "");
  const [mood, setMood] = useState<CategorySlug | "all">(start?.mood ?? "all");
  const [sort, setSort] = useState<Sort>("shelf");
  const list = useMemo(() => {
    const by = new Map(games.map((g) => [g.slug, g]));
    let l = q.trim() ? searchGames(q, index, 60).flatMap((s) => by.get(s) ?? []) : games;
    if (mood !== "all") l = l.filter((g) => g.category === mood);
    if (sort === "new") l = [...l].sort((a, b) => b.released.localeCompare(a.released) || a.title.localeCompare(b.title));
    if (sort === "name") l = [...l].sort((a, b) => a.title.localeCompare(b.title));
    return l;
  }, [games, index, q, mood, sort]);
  const calm = (f: () => void) => startTransition(f);
  const first = list.slice(0, 12), rest = list.slice(12);
  const item = (g: ShelfGame, i: number) => <li key={g.slug}><Globe game={g} eager={i < 6} tag={g.fresh ? "New" : undefined} /></li>;
  return (
    <>
      <div className="finder">
        <label className="finder-in"><Ico name="search" /><span className="vh">Search games</span><input type="search" placeholder="Snake, cars, 2048…" autoComplete="off" maxLength={60} value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <label className="finder-sort">Sort <select value={sort} onChange={(e) => { const v = e.target.value as Sort; calm(() => setSort(v)); }}>{SORTS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      </div>
      <div className="moods" role="group" aria-label="Filter games">
        <button type="button" aria-pressed={mood === "all"} onClick={() => calm(() => setMood("all"))}>Everything</button>
        {moods.map((m) => <button key={m.slug} type="button" aria-pressed={mood === m.slug} onClick={() => calm(() => setMood(m.slug))}>{m.name}</button>)}
      </div>
      <p className="vh" role="status">{list.length === 1 ? "1 game shown" : `${list.length} games shown`}</p>
      {list.length ? (
        <ViewTransition default="page">
          <div>
            <ul className="shelf">{first.map(item)}</ul>
            {rest.length ? <>{ad}<ul className="shelf shelf-next">{rest.map((g, i) => item(g, i + 12))}</ul></> : null}
          </div>
        </ViewTransition>
      ) : (
        <div className="empty">
          <h2>Nothing matches that</h2>
          <p>Try fewer letters, or look through everything.</p>
          <button type="button" className="btn snow" onClick={() => { setQ(""); setMood("all"); }}>Show every game</button>
        </div>
      )}
    </>
  );
}

/** Reads ?q= so links and search engines can open the catalogue on a search. */
export function FinderFromUrl(p: Omit<Parameters<typeof Finder>[0], "start">) {
  const params = useSearchParams();
  const q = (params.get("q") ?? "").slice(0, 60), m = params.get("in");
  const mood = p.moods.find((x) => x.slug === m)?.slug;
  return <Finder key={`${q}|${mood}`} {...p} start={{ q, mood }} />;
}
