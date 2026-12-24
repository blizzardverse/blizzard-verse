"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { artUrl } from "@/content/art";
import type { Game } from "@/content/types";
import { Drift } from "./drift";
import { GlobeBody, globeVars } from "./globe";
import { Ico } from "./icons";
import { motionAllowed, powerful } from "./power";
import { SaveButton } from "./save-button";
import { Snowfall } from "./snowfall";
import { TALL, World } from "./world";

export type StageGame = Pick<Game, "slug" | "title" | "line" | "theme" | "lockup" | "art">;

const HOLD_MS = 9000;

/** The front page: one living world fills the screen, its title standing behind the character. */
export function Stage({ games }: { games: StageGame[] }) {
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState(0);
  const [gust, setGust] = useState(0);
  const [paused, setPaused] = useState(false);
  const root = useRef<HTMLElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const seen = useRef(true);
  const swap = useRef(0);
  const game = games[at] ?? games[0];

  const go = useCallback((i: number, byHand: boolean) => {
    const n = (i + games.length) % games.length;
    if (byHand) setPaused(true);
    setPicked(n);
    window.clearTimeout(swap.current);
    const calm = !motionAllowed();
    if (!calm) setGust((g) => g + 1);
    swap.current = window.setTimeout(() => setAt(n), calm ? 0 : 230);
  }, [games.length]);

  useEffect(() => () => window.clearTimeout(swap.current), []);

  // Move on by itself until someone takes over.
  useEffect(() => {
    if (paused || !motionAllowed()) return;
    const t = window.setInterval(() => { if (seen.current && document.visibilityState === "visible") go(picked + 1, false); }, HOLD_MS);
    return () => window.clearInterval(t);
  }, [paused, picked, go]);

  // Warm up the next world so the change never waits for a download.
  useEffect(() => {
    const next = games[(at + 1) % games.length];
    if (!next || !powerful()) return;
    const t = window.setTimeout(() => {
      const tall = window.matchMedia(TALL).matches ? "-tall" : "";
      for (const f of [`hero${tall}`, `hero${tall}-cut`]) { const im = new Image(); im.decoding = "async"; im.src = artUrl(next, `${f}.avif`); }
    }, 1800);
    return () => window.clearTimeout(t);
  }, [at, games]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { seen.current = (e?.intersectionRatio ?? 0) > 0.35; }, { threshold: [0, 0.35, 0.7] });
    io.observe(el);
    // A little depth under the mouse. Desktop only, transform only.
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches || !motionAllowed() || !powerful()) return () => io.disconnect();
    let raf = 0;
    const move = (e: PointerEvent) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        el.style.setProperty("--mx", ((e.clientX / window.innerWidth - 0.5) * 2).toFixed(3));
        el.style.setProperty("--my", ((e.clientY / window.innerHeight - 0.5) * 2).toFixed(3));
      });
    };
    el.addEventListener("pointermove", move, { passive: true });
    return () => { io.disconnect(); cancelAnimationFrame(raf); el.removeEventListener("pointermove", move); };
  }, []);

  // Left/right on a controller or keyboard, wherever focus is on the stage.
  useEffect(() => {
    let raf = 0, held = false;
    const poll = () => {
      raf = requestAnimationFrame(poll);
      const pad = navigator.getGamepads?.().find((p) => p?.connected);
      if (!pad || !seen.current) return;
      const x = (pad.axes[0] ?? 0) + (pad.buttons[15]?.pressed ? 1 : 0) - (pad.buttons[14]?.pressed ? 1 : 0), a = pad.buttons[0]?.pressed;
      if (Math.abs(x) > 0.6 || a) {
        if (!held) { if (a) root.current?.querySelector<HTMLAnchorElement>("[data-start]")?.click(); else go(picked + Math.sign(x), true); }
        held = true;
      } else held = false;
    };
    const on = () => { cancelAnimationFrame(raf); poll(); }, off = () => cancelAnimationFrame(raf);
    window.addEventListener("gamepadconnected", on);
    window.addEventListener("gamepaddisconnected", off);
    if (navigator.getGamepads?.().some((p) => p?.connected)) on();
    return () => { off(); window.removeEventListener("gamepadconnected", on); window.removeEventListener("gamepaddisconnected", off); };
  }, [picked, go]);

  // Keep the chosen globe in view on narrow screens without moving the page.
  useEffect(() => {
    const box = dock.current, el = box?.children[picked] as HTMLElement | undefined;
    if (box && el && box.scrollWidth > box.clientWidth) box.scrollTo({ left: el.offsetLeft - box.clientWidth / 2 + el.offsetWidth / 2, behavior: motionAllowed() ? "smooth" : "auto" });
  }, [picked]);

  if (!game) return null;
  return (
    <section
      ref={root}
      className="stage over-art on-dark"
      aria-roledescription="carousel"
      aria-label="Featured games"
      style={{ "--deep": game.theme.deep, "--accent": game.theme.accent, "--from": game.theme.from } as CSSProperties}
      onKeyDown={(e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        go(picked + (e.key === "ArrowRight" ? 1 : -1), true);
        dock.current?.querySelectorAll("button")[(picked + (e.key === "ArrowRight" ? 1 : -1) + games.length) % games.length]?.focus({ preventScroll: true });
      }}
    >
      <World key={game.slug} game={game} first={at === 0 && gust === 0} morph />
      <Snowfall />
      <div className="stage-foot wrap" key={`f${game.slug}`} aria-live={paused ? "polite" : "off"}>
        <p className="stage-line">{game.line}</p>
        <div className="stage-go" data-world={game.slug}>
          <Link className="btn big" href={`/games/${game.slug}#play`} data-start>
            <Ico name="play" /> Play<span className="vh"> {game.title}</span>
          </Link>
          <SaveButton slug={game.slug} title={game.title} className="btn snow big square" />
        </div>
      </div>
      <Drift shape={0} />
      <div className="stage-dock">
        <div ref={dock} className="dock" role="group" aria-label="Choose a world">
          {games.map((g, i) => (
            <button key={g.slug} type="button" className="globe dock-item" aria-pressed={i === picked} aria-label={g.title} style={globeVars(g)} onClick={() => go(i, true)}>
              <GlobeBody game={g} small eager />
            </button>
          ))}
        </div>
        <button type="button" className="icon stage-hold" aria-label={paused ? "Let the worlds change on their own" : "Stop the worlds from changing"} onClick={() => setPaused((p) => !p)}>
          <Ico name={paused ? "play" : "pause"} />
        </button>
      </div>
      {gust > 0 ? <div className="gust" key={gust} aria-hidden="true"><i /><i /></div> : null}
    </section>
  );
}
