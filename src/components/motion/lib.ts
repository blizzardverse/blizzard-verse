/**
 * Pure, DOM-free helpers shared by the motion components (unit-tested in
 * tests/ui-motion). Parts of this file are adapted from React Bits
 * (https://github.com/DavidHDev/react-bits): the snow sprite sheet, depth
 * levels and sway model (PixelSnow) and the spring step (Magnet).
 * Copyright (c) 2026 David Haz. MIT + Commons Clause License Condition v1.0:
 * used as part of BlizzardVerse only, not redistributed as a component.
 * Full notice: THIRD_PARTY_NOTICES.md.
 */

export const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/** easeOutCubic; the curve used for count-ups and settle-ins. */
export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

/** Same curve as --ease-out-soft in globals.css, as a CSS string for WAAPI. */
export const EASE_OUT_SOFT = "cubic-bezier(0.22, 1, 0.36, 1)";

/* ------------------------------ count-up ------------------------------ */

/** Value of a count-up at `elapsed` ms. Always lands exactly on `to`. */
export function countValue(from: number, to: number, elapsed: number, duration: number): number {
  if (duration <= 0 || elapsed >= duration) return to;
  const v = from + (to - from) * easeOutCubic(elapsed / duration);
  return Math.round(v);
}

/** Count-ups scale with magnitude (small numbers feel instant), capped so they never drag. */
export function countDuration(to: number, base = 900, max = 1400): number {
  if (to <= 10) return 0;
  return Math.round(clamp(base + Math.log10(to) * 80, base, max));
}

/* ------------------------------- spring ------------------------------- */

export interface SpringState {
  x: number;
  v: number;
}

/** One semi-implicit Euler step of a damped spring toward `target`. */
export function springStep(s: SpringState, target: number, dt: number, stiffness = 170, damping = 18, mass = 1): SpringState {
  const step = clamp(dt, 0, 1 / 30);
  const force = -stiffness * (s.x - target) - damping * s.v;
  const v = s.v + (force / mass) * step;
  return { x: s.x + v * step, v };
}

export const springAtRest = (s: SpringState, target: number): boolean => Math.abs(s.x - target) < 0.05 && Math.abs(s.v) < 0.05;

/**
 * Magnetic pull for a pointer at (dx, dy) from an element's centre.
 * Linear in the distance, clamped to `max` px on each axis, and zero once the
 * pointer is further than `padding` px outside the element's box.
 */
export function magnetOffset(dx: number, dy: number, halfW: number, halfH: number, padding: number, strength: number, max: number): { x: number; y: number } {
  const outside = Math.hypot(Math.max(0, Math.abs(dx) - halfW), Math.max(0, Math.abs(dy) - halfH));
  if (outside > padding) return { x: 0, y: 0 };
  return { x: clamp(dx / strength, -max, max), y: clamp(dy / strength, -max, max) };
}

/* ------------------------------ sparks -------------------------------- */

export interface SparkVector {
  angle: number;
  /** distance in px */
  reach: number;
}

/** Evenly spaced burst directions with a small deterministic jitter. */
export function sparkVectors(count: number, radius: number, seed = 1): SparkVector[] {
  const rnd = seeded(seed);
  const n = clamp(Math.round(count), 1, 16);
  return Array.from({ length: n }, (_, i) => ({
    angle: (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.25,
    reach: radius * (0.8 + rnd() * 0.35),
  }));
}

/* ------------------------------- snow --------------------------------- */

/** Mulberry32: tiny seeded PRNG so the snow field is identical on every visit. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Depth levels, nearest last. Far flakes are many, small, slow and dim. */
export const SNOW_LEVELS = 4;
export const SNOW_WEIGHTS = [0.52, 0.29, 0.15, 0.04] as const;
export const SNOW_FALL = [12, 18, 27, 38] as const; // px/s
export const SNOW_LIGHT = [0.2, 0.3, 0.42, 0.55] as const; // alpha

/**
 * Pixel sprites per level ('@' core, 'o' body, 'x' tip; '.' empty), from the
 * PixelSnow snowflake sheet. Small on purpose: this is texture, not decoration.
 */
export const SNOW_SPRITES: readonly (readonly string[])[] = [
  ["@"],
  [".x.", "x@x", ".x."],
  ["..x..", "x.o.x", ".o@o.", "x.o.x", "..x.."],
  ["...x...", ".x.o.x.", "..ooo..", "xoo@oox", "..ooo..", ".x.o.x.", "...x..."],
];

export interface SpriteCell {
  x: number;
  y: number;
  /** relative brightness 0..1 */
  a: number;
}

/** Sprite rows → cells centred on the sprite's middle. */
export function spriteCells(rows: readonly string[]): SpriteCell[] {
  const h = rows.length;
  const w = rows[0]?.length ?? 0;
  const cells: SpriteCell[] = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      const a = ch === "@" ? 1 : ch === "o" ? 0.7 : ch === "x" ? 0.4 : 0;
      if (a > 0) cells.push({ x: x - (w - 1) / 2, y: y - (h - 1) / 2, a });
    }
  });
  return cells;
}

export function pickLevel(r: number): number {
  let total = 0;
  for (let i = 0; i < SNOW_LEVELS; i++) {
    total += SNOW_WEIGHTS[i] ?? 0;
    if (r <= total) return i;
  }
  return SNOW_LEVELS - 1;
}

/** Number of flakes for an area at a density of "flakes per 10 000 css px²", hard-capped. */
export function flakeCount(width: number, height: number, density: number, cap = 140): number {
  return Math.round(clamp(((width * height) / 10_000) * density, 0, cap));
}

/** Frame-rate limiter: whether a frame at `now` should draw given the last drawn frame. */
export function shouldDraw(now: number, lastDrawn: number, fps: number): boolean {
  return now - lastDrawn >= 1000 / fps - 1;
}

/* ------------------------------ stagger ------------------------------- */

/** Stagger delay (ms) for the i-th item of a batch, capped so long lists never wait. */
export function staggerDelay(i: number, step = 45, maxItems = 8): number {
  return Math.min(i, maxItems - 1) * step;
}
