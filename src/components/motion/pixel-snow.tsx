"use client";
/**
 * PixelSnow: sparse, slow, pixel-art snowfall for the homepage hero. Texture,
 * not spectacle.
 *
 * Adapted from React Bits "PixelSnow" (https://github.com/DavidHDev/react-bits,
 * src/ts-tailwind/Backgrounds/PixelSnow). Copyright (c) 2026 David Haz.
 * MIT + Commons Clause License Condition v1.0: used as part of BlizzardVerse,
 * not redistributed as a component. Full notice: THIRD_PARTY_NOTICES.md.
 *
 * Changes from the original: WebGL2 (bloom/blur passes, accumulation,
 * pointer push) replaced by a 2D canvas drawn at 1/`pixel` resolution and
 * upscaled with `image-rendering: pixelated`: a 1280x600 hero is a 427x200
 * canvas and ~60 drawImage calls per frame. Capped at 24 fps; starts in idle
 * time after hydration; pauses when off screen or the tab is hidden; not
 * created at all on small screens or with Data Saver; with reduced motion it
 * draws one still frame. Colour comes from the CSS `color` of the canvas, so
 * it follows the design tokens.
 */
import { useEffect, useRef, useState } from "react";
import { SNOW_FALL, SNOW_LIGHT, SNOW_SPRITES, clamp, flakeCount, pickLevel, seeded, shouldDraw, spriteCells } from "./lib";
import { lightweightNow, motionAllowedNow, useMotionAllowed } from "./use-motion";

export interface PixelSnowProps {
  /** Flakes per 10 000 css px² (hard cap 140). */
  density?: number;
  /** Fall speed multiplier. */
  speed?: number;
  /** Constant sideways drift in px/s (negative = left). */
  wind?: number;
  /** css px per sprite pixel. */
  pixel?: number;
  fps?: number;
  /** Tailwind classes; the text colour is the snow colour (default text-fg). */
  className?: string;
}

interface Flake {
  level: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  rate: number;
  drift: number;
}

export function PixelSnow({ density = 0.6, speed = 1, wind = -4, pixel = 3, fps = 24, className }: PixelSnowProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const motion = useMotionAllowed();
  const [mounted, setMounted] = useState(false);

  // Decide once on the client whether this device gets a canvas at all.
  useEffect(() => {
    if (lightweightNow()) return;
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(() => setMounted(true), { timeout: 1500 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(() => setMounted(true), 300);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !mounted) return;
    const parent = canvas.parentElement;
    if (!parent) return;

    const color = getComputedStyle(canvas).color || "rgb(238 241 245)";
    const sprites = SNOW_SPRITES.map((rows, level) => {
      const cells = spriteCells(rows);
      const size = rows.length;
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const g = c.getContext("2d");
      if (g) {
        g.fillStyle = color;
        for (const cell of cells) {
          g.globalAlpha = cell.a * (SNOW_LIGHT[level] ?? 0.5);
          g.fillRect(cell.x + (size - 1) / 2, cell.y + (size - 1) / 2, 1, 1);
        }
      }
      return { c, half: size / 2 };
    });

    const rng = seeded(4271);
    const flakes: Flake[] = [];
    const view = { w: 1, h: 1 };
    let t = 0;
    let intro = motionAllowedNow() ? 0 : 1;
    let raf = 0;
    let last = 0;
    let lastDrawn = -Infinity;
    let visible = true;

    const spawn = (f: Flake, top: boolean) => {
      f.level = pickLevel(rng());
      f.x = rng() * (view.w + 20) - 10;
      f.y = top ? -4 - rng() * 12 : rng() * view.h;
      f.vx = 0;
      f.vy = (SNOW_FALL[f.level] ?? 16) / pixel;
      f.phase = rng() * Math.PI * 2;
      f.rate = 0.5 + rng() * 0.8;
      f.drift = 0.7 + rng() * 0.6;
    };

    const resize = () => {
      const r = parent.getBoundingClientRect();
      view.w = Math.max(1, Math.ceil(r.width / pixel));
      view.h = Math.max(1, Math.ceil(r.height / pixel));
      canvas.width = view.w;
      canvas.height = view.h;
      const n = flakeCount(r.width, r.height, density);
      while (flakes.length < n) {
        const f: Flake = { level: 0, x: 0, y: 0, vx: 0, vy: 0, phase: 0, rate: 1, drift: 1 };
        spawn(f, false);
        flakes.push(f);
      }
      flakes.length = n;
      draw();
    };

    const simulate = (dt: number) => {
      const ease = 1 - Math.exp(-dt * 2.2);
      for (const f of flakes) {
        const swing = Math.sin(t * f.rate + f.phase) * (3 + f.level * 3);
        const tx = ((wind + swing) * f.drift) / pixel;
        const ty = ((SNOW_FALL[f.level] ?? 16) * speed * f.drift) / pixel;
        f.vx += (tx - f.vx) * ease;
        f.vy += (ty - f.vy) * ease;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        if (f.y > view.h + 6) spawn(f, true);
        if (f.x < -8) f.x += view.w + 16;
        else if (f.x > view.w + 8) f.x -= view.w + 16;
      }
    };

    function draw() {
      if (!ctx) return;
      ctx.clearRect(0, 0, view.w, view.h);
      for (const f of flakes) {
        const s = sprites[f.level];
        if (!s) continue;
        ctx.globalAlpha = intro;
        ctx.drawImage(s.c, Math.round(f.x - s.half), Math.round(f.y - s.half));
      }
      ctx.globalAlpha = 1;
    }

    const frame = (now: number) => {
      raf = 0;
      if (!visible || !motionAllowedNow()) return;
      raf = requestAnimationFrame(frame);
      if (!shouldDraw(now, lastDrawn, fps)) return;
      const dt = last ? clamp((now - last) / 1000, 0, 0.1) : 1 / fps;
      last = now;
      lastDrawn = now;
      t += dt;
      intro = Math.min(1, intro + dt / 1.4);
      simulate(dt);
      draw();
    };
    const start = () => {
      if (raf || !visible || !motionAllowedNow()) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };

    const ro = new ResizeObserver(resize);
    ro.observe(parent);
    const io = new IntersectionObserver((entries) => {
      visible = entries.some((e) => e.isIntersecting) && document.visibilityState === "visible";
      if (visible) start();
      else stop();
    });
    io.observe(canvas);
    const onVis = () => {
      visible = document.visibilityState === "visible";
      if (visible) start();
      else stop();
    };
    document.addEventListener("visibilitychange", onVis);
    resize();
    start();

    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [mounted, motion, density, speed, wind, pixel, fps]);

  if (!mounted) return null;
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      data-pixel-snow=""
      data-running={motion ? "true" : "false"}
      className={`pointer-events-none absolute inset-0 size-full [image-rendering:pixelated] ${className ?? "text-fg"}`}
    />
  );
}
