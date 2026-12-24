import Link from "next/link";
import type { CSSProperties } from "react";
import { artUrl } from "@/content/art";
import type { Game } from "@/content/types";
import { Lockup } from "./lockup";

/** Wide scenes for the dark end of the page: one large, the rest beside it. */
export function Reel({ games }: { games: Game[] }) {
  return (
    <ul className="reel">
      {games.map((g) => (
        <li key={g.slug} style={{ "--deep": g.theme.deep, "--accent": g.theme.accent } as CSSProperties}>
          <Link href={`/games/${g.slug}`} data-world={g.slug}>
            {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized AVIF files, no optimizer needed */}
            <img src={artUrl(g, "wide.avif")} alt="" width={1280} height={720} loading="lazy" decoding="async" data-morph draggable={false} />
            <span className="reel-text"><Lockup data={g.lockup} as="h3" /><span>{g.line}</span></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
