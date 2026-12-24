import Link from "next/link";
import type { CSSProperties } from "react";
import { artUrl } from "@/content/art";
import type { Game } from "@/content/types";

export type GlobeGame = Pick<Game, "slug" | "title" | "line"> & { theme: Pick<Game["theme"], "accent" | "from">; art: Pick<Game["art"], "v" | "clip">; cover?: string | null };

export function globeVars(g: GlobeGame): CSSProperties {
  const vars: Record<`--${string}`, string> = { "--accent": g.theme.accent, "--from": g.theme.from };
  return vars;
}

/** Glass, world and base. Purely visual: the name next to it carries the meaning. */
export function GlobeBody({ game, small, eager }: { game: GlobeGame; small?: boolean; eager?: boolean }) {
  return (
    <span className="globe-body">
      <span className="globe-world" data-clip={game.art.clip ? artUrl(game, "clip.mp4") : undefined}>
        {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized AVIF files, no optimizer needed */}
        <img src={game.cover ?? artUrl(game, small ? "globe-s.avif" : "globe.avif")} alt="" width={small ? 216 : 480} height={small ? 216 : 480} loading={eager ? "eager" : "lazy"} decoding="async" draggable={false} />
        <span className="globe-snow" />
      </span>
      <span className="globe-shell" />
      <span className="globe-ring" />
    </span>
  );
}

/** A game on the shelf. Hovering shakes the globe and brings its world to life (see GlobeLife). */
export function Globe({ game, small, eager, tag }: { game: GlobeGame; small?: boolean; eager?: boolean; tag?: string }) {
  return (
    <Link href={`/games/${game.slug}`} className="globe" style={globeVars(game)} data-world={game.slug} title={game.line}>
      {tag ? <span className="globe-tag">{tag}</span> : null}
      <GlobeBody game={game} small={small} eager={eager} />
      <span className="globe-name">{game.title}</span>
    </Link>
  );
}
