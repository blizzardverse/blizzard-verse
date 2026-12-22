import widths from "./display-widths.json";
import type { GameTheme, Lockup } from "./types";

/** Letter-spacing of titles in em. Must match `.lock` in site.css. */
const TRACK = -0.03;
const NARROW = widths["50"] as Record<string, number>;
const WIDE = widths["150"] as Record<string, number>;

/** Width of a line in em at a given letter width. The font's axis is linear between 50 and 150 percent. */
export function measure(text: string, wdth: number): number {
  const k = (wdth - 50) / 100;
  let sum = 0;
  for (const ch of text) {
    const lo = NARROW[ch] ?? 0.36, hi = WIDE[ch] ?? 1.02;
    sum += lo + (hi - lo) * k + TRACK;
  }
  return sum - TRACK;
}

/** Titles are set as a block: every line gets the letter width that makes it exactly as long as the others. */
export function lockup(title: string): Lockup {
  const words = title.trim().split(/\s+/).slice(0, 8);
  const lines = words.length <= 3 ? words : words.reduce<string[]>((rows, w) => {
    const last = rows[rows.length - 1];
    if (last !== undefined && last.length + w.length < 12) rows[rows.length - 1] = `${last} ${w}`;
    else rows.push(w);
    return rows;
  }, []);
  const target = Math.max(Math.min(...lines.map((l) => measure(l, 150))), Math.max(...lines.map((l) => measure(l, 58))));
  return {
    em: +target.toFixed(3),
    lines: lines.map((t) => {
      const lo = measure(t, 50), hi = measure(t, 150);
      return { t, w: +Math.min(150, Math.max(50, 50 + ((target - lo) / (hi - lo)) * 100)).toFixed(1) };
    }),
  };
}

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c: number[]) => "#" + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
const mix = (a: string, b: string, k: number) => { const q = rgb(b); return hex(rgb(a).map((v, i) => v + ((q[i] ?? 0) - v) * k)); };
function luminance(h: string): number {
  const [r = 0, g = 0, b = 0] = rgb(h).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export interface Palette { bg: string; accent: string; from: string; to: string }

/** Page colours for one game. `deep` always carries white text comfortably. */
export function theme(p: Palette): GameTheme {
  let deep = p.bg;
  for (let i = 0; i < 20 && contrast(deep, "#ffffff") < 7.5; i++) deep = mix(deep, "#0a1030", 0.12);
  return { deep, mid: mix(deep, p.from, 0.35), from: p.from, to: p.to, accent: p.accent, onAccent: contrast(p.accent, "#141b45") >= 4.5 ? "#141b45" : "#ffffff", soft: mix("#ffffff", p.from, 0.14) };
}
