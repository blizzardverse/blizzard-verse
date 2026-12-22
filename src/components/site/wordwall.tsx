"use client";
import Link from "next/link";
import { useRef } from "react";
import { GlobeBody, globeVars, type GlobeGame } from "./globe";

/** Puzzle names set large. Pointing at one floats its globe next to the cursor; on touch it sits beside the name. */
export function Wordwall({ games }: { games: GlobeGame[] }) {
  const box = useRef<HTMLUListElement>(null);
  return (
    <ul
      ref={box}
      className="wall"
      onPointerMove={(e) => {
        if (e.pointerType !== "mouse" || !box.current) return;
        const r = box.current.getBoundingClientRect();
        box.current.style.setProperty("--px", `${(e.clientX - r.left).toFixed(0)}px`);
        box.current.style.setProperty("--py", `${(e.clientY - r.top).toFixed(0)}px`);
      }}
    >
      {games.map((g) => (
        <li key={g.slug}>
          <Link href={`/games/${g.slug}`} className="globe wall-row" style={globeVars(g)} data-world={g.slug}>
            <span className="wall-name">{g.title}</span>
            <span className="wall-line">{g.line}</span>
            <span className="wall-globe"><GlobeBody game={g} small /></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
