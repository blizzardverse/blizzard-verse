"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { startTransition, useEffect, useRef, useState } from "react";
import type { GlobeGame } from "./globe";
import { Ico, Mark } from "./icons";
import { motionAllowed } from "./power";
import { Search } from "./search";

const LINKS = [
  { href: "/games", label: "All games" },
  { href: "/categories", label: "Categories" },
  { href: "/my", label: "My shelf" },
];

export function Header({ games, brand }: { games: SearchGame[]; brand: string }) {
  const path = usePathname();
  const ref = useRef<HTMLElement>(null);
  const [seek, setSeek] = useState(false);

  // One observer instead of a scroll listener: the header turns solid once the top of the page is gone.
  useEffect(() => {
    const mark = document.getElementById("top");
    if (!mark) return;
    const io = new IntersectionObserver(([e]) => { if (ref.current) ref.current.dataset.stuck = String(!e?.isIntersecting); });
    io.observe(mark);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if ((e.key === "/" || (e.key === "k" && (e.metaKey || e.ctrlKey))) && !el.closest("input, textarea, select, [contenteditable]")) { e.preventDefault(); setSeek(true); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  return (
    <>
      <header ref={ref} className="head">
        <div className="wrap">
          <Link href="/" className="mark" aria-label={`${brand}, home`}><Mark /><span>{brand}</span></Link>
          <nav className="nav" aria-label="Main">
            {LINKS.map((l) => <Link key={l.href} href={l.href} aria-current={path === l.href || path.startsWith(`${l.href}/`) ? "page" : undefined}>{l.label}</Link>)}
          </nav>
          <button type="button" className="seek" onClick={() => setSeek(true)} aria-label="Search games" aria-keyshortcuts="/"><Ico name="search" /><span>Search</span><kbd aria-hidden="true">/</kbd></button>
          <Link href="/my" className="icon only-small" aria-label="My shelf"><Ico name="shelf" /></Link>
          <Shake games={games} />
        </div>
      </header>
      {seek ? <Search games={games} onClose={() => setSeek(false)} /> : null}
    </>
  );
}

export type SearchGame = GlobeGame & { words: string };

/** Shake the globe, get a game. Never the one you are looking at. */
export function Shake({ games, className = "icon shake", label }: { games: { slug: string; title: string }[]; className?: string; label?: string }) {
  const router = useRouter();
  const path = usePathname();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      data-busy={busy}
      aria-label={label ? undefined : "Shake for a random game"}
      title="Shake for a random game"
      onClick={() => {
        const pool = games.filter((g) => !path.endsWith(`/${g.slug}`));
        const pick = pool[Math.floor(Math.random() * pool.length)];
        if (!pick || busy) return;
        setBusy(true);
        router.prefetch(`/games/${pick.slug}`);
        window.setTimeout(() => { startTransition(() => router.push(`/games/${pick.slug}`)); window.setTimeout(() => setBusy(false), 900); }, motionAllowed() ? 620 : 0);
      }}
    >
      <span className="shake-mark">{label ? <Mark /> : <Ico name="shake" />}</span>
      {label}
    </button>
  );
}
