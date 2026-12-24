"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { artUrl } from "@/content/art";
import type { Game } from "@/content/types";
import { drawCut } from "./live-cut";
import { Lockup } from "./lockup";
import { motionAllowed, powerful } from "./power";

export type WorldGame = Pick<Game, "slug" | "title" | "theme" | "lockup" | "art"> & { cover?: string | null };
export const TALL = "(max-aspect-ratio: 4/5)";

/**
 * A game's world filling its box, with the title set behind the character. Starts as two still
 * pictures; where the device and connection allow it, a short film takes over.
 */
export function World({ game, first, heading = "h2", morph }: { game: WorldGame; first?: boolean; heading?: "h1" | "h2"; morph?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);
  const film = artUrl(game, "hero.mp4"), filmTall = artUrl(game, "hero-tall.mp4");

  useEffect(() => {
    const v = video.current, c = canvas.current;
    if (!v || !c || !game.art.live || !powerful() || !motionAllowed()) return;
    const tall = window.matchMedia(TALL).matches;
    let stop: (() => void) | null = null;
    // The still is already on screen; the film follows when the page has settled.
    const t = window.setTimeout(() => {
      v.src = tall ? filmTall : film;
      v.play().then(() => { stop = drawCut(v, c, tall ? 540 : 1280, tall ? 960 : 720, () => setLive(true)); }).catch(() => undefined);
    }, first ? 900 : 350);
    const io = new IntersectionObserver(([e]) => { if (!v.src) return; if (e?.isIntersecting) v.play().catch(() => undefined); else v.pause(); });
    io.observe(v);
    return () => { window.clearTimeout(t); io.disconnect(); stop?.(); v.pause(); v.removeAttribute("src"); v.load(); };
  }, [film, filmTall, game.art.live, first]);

  const hero = game.art.hero;
  const focus: (CSSProperties & Record<"--fx", number>) | undefined = hero ? undefined : { "--fx": game.cover ? 0.5 : game.art.focus };
  const layer = (cut: "" | "-cut") => (
    <picture>
      {hero ? <source media={TALL} srcSet={artUrl(game, `hero-tall${cut}.avif`)} type="image/avif" width={540} height={960} /> : null}
      <img src={game.cover ?? artUrl(game, hero ? `hero${cut}.avif` : "wide.avif")} alt="" width={1280} height={720} fetchPriority={first && !cut ? "high" : "auto"} loading="eager" decoding={first ? "sync" : "async"} draggable={false} />
    </picture>
  );
  return (
    <div className="world" data-live={live} data-flat={!hero} style={focus}>
      <div className="world-far"><div className="cover" data-morph={morph ? "" : undefined}>{layer("")}{hero ? <video ref={video} muted loop playsInline preload="none" tabIndex={-1} aria-hidden="true" /> : null}</div></div>
      <div className="world-shade" />
      <div className="wrap world-title"><Lockup data={game.lockup} as={heading} /></div>
      {hero ? <div className="world-near" aria-hidden="true"><div className="cover">{layer("-cut")}<canvas ref={canvas} /></div></div> : null}
      <div className="world-foot" />
    </div>
  );
}
