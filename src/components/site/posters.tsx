import Link from "next/link";
import type { CSSProperties } from "react";
import { artUrl } from "@/content/art";
import type { Game } from "@/content/types";
import { Lockup } from "./lockup";

/** Tall posters side by side. The one you point at opens up, the others make room. */
export function Posters({ games }: { games: Game[] }) {
  return (
    <ul className="posters">
      {games.map((g) => (
        <li key={g.slug} style={{ "--deep": g.theme.deep, "--accent": g.theme.accent } as CSSProperties}>
          <Link href={`/games/${g.slug}`} data-world={g.slug}>
            {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized AVIF files, no optimizer needed */}
            <img src={artUrl(g, "tall.avif")} alt="" width={720} height={960} loading="lazy" decoding="async" data-morph draggable={false} />
            <span className="poster-text"><Lockup data={g.lockup} as="h3" /><span>{g.line}</span></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
