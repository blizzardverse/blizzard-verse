"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { searchGames } from "@/content/search";
import { track } from "@/lib/client/analytics";
import { useRecent } from "@/lib/client/hooks";
import { GlobeBody, globeVars } from "./globe";
import type { SearchGame } from "./header";
import { Ico } from "./icons";

/** Instant search over the whole shelf. The list is already in the page, so there is nothing to wait for. */
export function Search({ games, onClose }: { games: SearchGame[]; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const recent = useRecent();
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const by = useMemo(() => new Map(games.map((g) => [g.slug, g])), [games]);
  const hits = useMemo(() => {
    const slugs = q.trim() ? searchGames(q, games) : [...new Set([...recent.map((r) => r.slug), ...games.map((g) => g.slug)])];
    return slugs.flatMap((s) => by.get(s) ?? []).slice(0, 8);
  }, [q, games, by, recent]);

  useEffect(() => {
    const d = box.current;
    if (d && !d.open) d.showModal();
  }, []);

  const open = (slug: string) => {
    if (q.trim()) track("search_performed", { props: { query: q.trim().slice(0, 60), results: hits.length } });
    onClose();
    router.push(`/games/${slug}`);
  };

  return (
    <dialog
      ref={box}
      className="search"
      aria-label="Search games"
      onClose={onClose}
      onClick={(e) => { if (e.target === box.current) onClose(); }}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") { e.preventDefault(); setAt((a) => Math.min(hits.length - 1, a + 1)); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); }
        else if (e.key === "Enter" && hits[at]) { e.preventDefault(); open(hits[at].slug); }
      }}
    >
      <div className="search-in">
        <div className="search-bar">
          <Ico name="search" />
          <input
            autoFocus
            type="text"
            inputMode="search"
            enterKeyHint="go"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Snake, cars, 2048…"
            aria-label="Search games"
            aria-controls="hits"
            aria-activedescendant={hits[at] ? `hit-${hits[at].slug}` : undefined}
            role="combobox"
            aria-expanded={hits.length > 0}
            autoComplete="off"
            maxLength={60}
            value={q}
            onChange={(e) => { setQ(e.target.value); setAt(0); }}
          />
          <button type="button" className="icon" aria-label="Close search" onClick={onClose}><Ico name="close" /></button>
        </div>
        {hits.length ? (
          <ul id="hits" role="listbox" aria-label="Games">
            {hits.map((g, i) => (
              <li key={g.slug} id={`hit-${g.slug}`} role="option" aria-selected={i === at}>
                <Link href={`/games/${g.slug}`} tabIndex={-1} style={globeVars(g)} onMouseMove={() => setAt(i)} onClick={(e) => { e.preventDefault(); open(g.slug); }}>
                  <span className="mini"><GlobeBody game={g} small eager /></span>
                  <span><b>{g.title}</b><small>{g.line}</small></span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="search-none">Nothing on the shelf matches “{q.trim()}”. Try a simpler word, like <button type="button" className="link" onClick={() => setQ("run")}>run</button> or <button type="button" className="link" onClick={() => setQ("puzzle")}>puzzle</button>.</p>
        )}
      </div>
    </dialog>
  );
}
