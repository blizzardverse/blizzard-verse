import * as THREE from "three";
import { Rng, smooth, lerp } from "./util";

/** Tileable fractal value noise in 0..1. Built once at load; no image downloads. */
export function noiseField(size: number, cells = 8, octaves = 4, seed = 1, gain = 0.5): Float32Array {
  const out = new Float32Array(size * size); let amp = 1, tot = 0;
  for (let o = 0; o < octaves; o++, amp *= gain) {
    const c = cells << o, r = new Rng(seed * 7919 + o * 104729), g = new Float32Array(c * c); for (let i = 0; i < g.length; i++) g[i] = r.next();
    for (let y = 0; y < size; y++) { const fy = (y / size) * c, y0 = Math.floor(fy), ty = smooth(fy - y0), r0 = (y0 % c) * c, r1 = ((y0 + 1) % c) * c;
      for (let x = 0; x < size; x++) { const fx = (x / size) * c, x0 = Math.floor(fx), tx = smooth(fx - x0), a = x0 % c, b = (x0 + 1) % c; out[y * size + x]! += amp * lerp(lerp(g[r0 + a]!, g[r0 + b]!, tx), lerp(g[r1 + a]!, g[r1 + b]!, tx), ty); } }
    tot += amp;
  }
  for (let i = 0; i < out.length; i++) out[i]! /= tot; return out;
}
function finish(data: Uint8Array, size: number, aniso = 4, srgb = false) {
  const t = new THREE.DataTexture(data as any, size, size, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
/** r: soft noise, g: fine noise, b: sparse sparkle mask, a: ridges. Shared by snow, clouds, ground detail. */
export function noiseTexture(size = 256) {
  const a = noiseField(size, 4, 5, 3), b = noiseField(size, 16, 4, 9), c = noiseField(size, 6, 4, 21), r = new Rng(77), d = new Uint8Array(size * size * 4);
  for (let i = 0; i < a.length; i++) { d[i * 4] = a[i]! * 255; d[i * 4 + 1] = b[i]! * 255; d[i * 4 + 2] = r.next() > 0.985 ? 120 + r.next() * 135 : 0; d[i * 4 + 3] = (1 - Math.abs(c[i]! * 2 - 1)) * 255; }
  return finish(d, size);
}
/** How far a slope reaches, in grey steps from one texel to the next: ridges, fine noise. */
export const SLOPE_RANGE = [18, 25] as const;
/** The slopes of the shared noise, ready made: ridges in rg, fine noise in ba. Relief then takes two lookups instead of six. */
export function slopeTexture(noise: THREE.DataTexture) {
  const { data, width: n } = noise.image as { data: Uint8Array; width: number }, d = new Uint8Array(n * n * 4), at = (x: number, y: number, c: number) => data[(((y + n) % n) * n + ((x + n) % n)) * 4 + c]!, put = (v: number, r: number) => Math.round(Math.min(1, Math.max(-1, v / 2 / r)) * 127 + 128);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = (y * n + x) * 4; [3, 1].forEach((c, k) => { d[i + k * 2] = put(at(x + 1, y, c) - at(x - 1, y, c), SLOPE_RANGE[k]!); d[i + k * 2 + 1] = put(at(x, y + 1, c) - at(x, y - 1, c), SLOPE_RANGE[k]!); }); }
  return finish(d, n);
}
/** Turns any height function into a tangent-space normal map. */
export function normalFrom(h: Float32Array, size: number, strength = 2, aniso = 8) {
  const d = new Uint8Array(size * size * 4), at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const dx = (at(x - 1, y) - at(x + 1, y)) * strength * size / 64, dy = (at(x, y - 1) - at(x, y + 1)) * strength * size / 64, l = 1 / Math.hypot(dx, dy, 1), i = (y * size + x) * 4; d[i] = (dx * l * 0.5 + 0.5) * 255; d[i + 1] = (dy * l * 0.5 + 0.5) * 255; d[i + 2] = (l * 0.5 + 0.5) * 255; d[i + 3] = 255; }
  return finish(d, size, aniso);
}
/** Paints a canvas and returns it as a texture (labels, decals, road markings, gradients). */
export function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, o: { srgb?: boolean; repeat?: boolean; aniso?: number } = {}) {
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h; draw(cv.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(cv); if (o.srgb !== false) t.colorSpace = THREE.SRGBColorSpace; if (o.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = o.aniso ?? 8; return t;
}
