/** Small maths helpers shared by every game. */
export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number) => clamp((v - a) / (b - a));
/** Frame-rate independent smoothing: `k` is how much of the gap closes per second (bigger = snappier). */
export const damp = (a: number, b: number, k: number, dt: number) => lerp(b, a, Math.exp(-k * dt));
export const smooth = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };
export const mod = (n: number, m: number) => ((n % m) + m) % m;
export const TAU = Math.PI * 2;

export const ease = {
  out: (t: number) => 1 - Math.pow(1 - t, 3),
  in: (t: number) => t * t * t,
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  back: (t: number) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
  elastic: (t: number) => (t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin(((t * 10 - 0.75) * TAU) / 3) + 1),
  bounce: (t: number) => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; },
  linear: (t: number) => t,
};

/** Seedable random numbers (mulberry32) so runs can be replayed in tests. */
export class Rng {
  s: number;
  constructor(seed = (Math.random() * 2 ** 32) >>> 0) { this.s = seed >>> 0; }
  next() { let t = (this.s += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  int(a: number, b: number) { return Math.floor(this.range(a, b + 1)); }
  pick<T>(l: readonly T[]): T { return l[Math.floor(this.next() * l.length)]!; }
  chance(p: number) { return this.next() < p; }
  sign() { return this.next() < 0.5 ? -1 : 1; }
  shuffle<T>(l: T[]): T[] { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(this.next() * (i + 1)); [l[i], l[j]] = [l[j]!, l[i]!]; } return l; }
  /** Weighted pick: { name: weight }. */
  weighted<K extends string>(w: Record<K, number>): K { let t = 0; for (const k in w) t += w[k]; let r = this.next() * t; for (const k in w) { r -= w[k]; if (r <= 0) return k; } return Object.keys(w)[0] as K; }
}

/** Reuses objects instead of creating garbage mid-run (garbage collection causes visible hitches). */
export class Pool<T> {
  free: T[] = []; live: T[] = [];
  constructor(private make: () => T, private reset?: (o: T) => void) {}
  get(): T { const o = this.free.pop() ?? this.make(); this.live.push(o); return o; }
  put(o: T) { const i = this.live.indexOf(o); if (i < 0) return; this.live[i] = this.live[this.live.length - 1]!; this.live.pop(); this.reset?.(o); this.free.push(o); }
  /** Removes every live item for which `dead` is true. */
  sweep(dead: (o: T) => boolean) { for (let i = this.live.length - 1; i >= 0; i--) { const o = this.live[i]!; if (dead(o)) { this.live[i] = this.live[this.live.length - 1]!; this.live.pop(); this.reset?.(o); this.free.push(o); } } }
  clear() { while (this.live.length) { const o = this.live.pop()!; this.reset?.(o); this.free.push(o); } }
}
export const fmt = (n: number) => Math.floor(n).toLocaleString("en-US");
