import type { ShotName } from "./bat";
import type { Bowl, Player } from "./teams";
/* How a cricket ball flies, bounces, swings, turns and leaves the bat. Metres, seconds. The middle of the pitch is 0, the striker's stumps stand at z = +10.06,
   he looks along -z; +x is the off side of a right-hander. No pictures in here, so whole matches can be played in a test. */
export type P3 = [number, number, number];
export const STUMPS = 10.06, CREASE = 8.84, R = 0.036, G = 9.81, HALF = 0.1143 /* half the wicket */, TALL = 0.711, DT = 1 / 120, DRAG = 0.0056;
/** What a pitch does: pace off it, bounce, seam movement, turn. 0 to 1, a normal one has 0.5 everywhere. */
export interface Strip { pace: number; bounce: number; seam: number; turn: number }
/** The air and the grass: swing, how much the outfield holds the ball, wind across and along. */
export interface Air { swing: number; slow: number; wind: [number, number] }
export type Kind = "seam" | "out" | "in" | "cutter" | "slower" | "stock" | "straight" | "other" | "top";
/** Names on the buttons for each sort of bowler. */
export const KINDS: Record<Bowl, [Kind, string, string][]> = {
  fast: [["seam", "Straight", "Hits the seam"], ["out", "Outswing", "Away from the bat"], ["in", "Inswing", "Into the pads"], ["cutter", "Cutter", "Grips and moves"], ["slower", "Slower", "30 km/h less"]],
  medium: [["seam", "Straight", "Hits the seam"], ["out", "Outswing", "Away from the bat"], ["in", "Inswing", "Into the pads"], ["cutter", "Cutter", "Grips and moves"], ["slower", "Slower", "25 km/h less"]],
  off: [["stock", "Off break", "Turns in"], ["straight", "Arm ball", "Goes straight on"], ["other", "Doosra", "Turns away"], ["top", "Top spin", "Dips and jumps"]], leg: [["stock", "Leg break", "Turns away"], ["other", "Googly", "Turns in"], ["straight", "Slider", "Skids on"], ["top", "Top spin", "Dips and jumps"]],
};
export interface Pitched { how: Bowl; leftArm: boolean; kind: Kind; /** Metres a second out of the hand. */ speed: number; /** Where it should pitch: line across, metres in front of the striker's stumps. */ line: number; length: number; from: P3; /** The striker is left-handed: words such as "away" follow him. */ toLeft: boolean; /** How well it was let go, 0 to 1: the better, the later the batter sees what it is. */ guile?: number }
export interface Path { at: Float32Array; n: number; /** Seconds of the first bounce, and of every later one. */ bounce: number; bounces: number[]; /** Metres it moved in the air, degrees off the pitch: for the commentary. */ swung: number; turned: number; speed: number }
export const pos = (p: Path, t: number): P3 => { const k = Math.max(0, Math.min(p.n - 1.001, t / DT)), i = Math.floor(k), u = k - i, a = p.at; return [0, 1, 2].map((e) => a[i * 3 + e]! + (a[i * 3 + 3 + e]! - a[i * 3 + e]!) * u) as P3; };
export const vel = (p: Path, t: number): P3 => { const a = pos(p, t - DT / 2), b = pos(p, t + DT / 2); return [(b[0] - a[0]) / DT, (b[1] - a[1]) / DT, (b[2] - a[2]) / DT]; };
/** When the ball passes a line across the pitch. */
export const passes = (p: Path, z: number): number => { for (let i = 1; i < p.n; i++) if (p.at[i * 3 + 2]! >= z) { const a = p.at[i * 3 - 1]!, b = p.at[i * 3 + 2]!; return (i - 1 + (z - a) / (b - a || 1)) * DT; } return (p.n - 1) * DT; };

export type Rnd = () => number;
export const gauss = (r: Rnd) => { let s = 0; for (let i = 0; i < 6; i++) s += r(); return (s - 3) * 1.41; };
const PACE: Record<Bowl, [number, number]> = { fast: [36.5, 41.8], medium: [31.5, 35.5], off: [22.6, 26.0], leg: [21.6, 25.2] };
/** A bowler's own speed, from his rating, with a little of the day in it. */
export const pace = (p: Player, k: Kind, r: Rnd) => { const [a, b] = PACE[p.how], v = a + (b - a) * Math.max(0, Math.min(1, (p.bowl - 40) / 55)) + gauss(r) * 0.45; return v * (k === "slower" ? 0.78 : k === "cutter" ? 0.90 : k === "straight" ? 1.05 : k === "top" ? 0.95 : 1); };
export const spins = (h: Bowl) => h === "off" || h === "leg";

/** Which way the ball moves, seen along +x, 1 or -1 or 0: in the air and off the pitch. */
function moves(d: Pitched): { air: number; turn: number; dip: number; lift: number; skid: number } {
  const away = d.toLeft ? -1 : 1, arm = d.leftArm ? -1 : 1;
  if (!spins(d.how)) return { air: d.kind === "out" ? away : d.kind === "in" ? -away : 0, turn: d.kind === "cutter" ? (d.how === "fast" ? away : -away) : 0, dip: d.kind === "slower" ? 1.4 : 0, lift: 0, skid: 0 };
  const stock = (d.how === "off" ? -1 : 1) * arm; return { air: d.kind === "straight" ? 0.35 * stock : -0.55 * stock, turn: d.kind === "stock" ? stock : d.kind === "other" ? -stock * 0.8 : d.kind === "top" ? stock * 0.18 : 0, dip: d.kind === "top" ? 3.4 : 1.6, lift: d.kind === "top" ? 0.16 : 0, skid: d.kind === "straight" ? 1 : 0 };
}
/** The whole way of a delivery: out of the hand, off the pitch, past the bat. */
export function deliver(d: Pitched, pitch: Strip, air: Air, skill: number, r: Rnd): Path {
  const m = moves(d), quick = !spins(d.how), sw = quick ? m.air * (1.1 + 3.6 * air.swing) * (0.55 + skill * 0.6) * (d.speed > 38 ? 0.9 : 1.05) : m.air * 1.3, nip = quick ? (m.turn ? m.turn * (1.3 + 2.6 * pitch.turn + pitch.seam) : gauss(r) * (0.30 + 0.75 * pitch.seam) * (d.kind === "seam" ? 1.15 : 0.6)) : m.turn * (1.7 + 5.6 * pitch.turn) * (0.55 + skill * 0.6) + gauss(r) * 0.35;
  const tz = STUMPS - d.length, tx = d.line, dz = tz - d.from[2], sim = (v: P3): Path => {
    const a = new Float32Array(3 * 400); let [x, y, z] = d.from, [vx, vy, vz] = v, n = 0, first = -1; const bounces: number[] = [];
    for (; n < 399; n++) {
      a[n * 3] = x; a[n * 3 + 1] = y; a[n * 3 + 2] = z; if (z > STUMPS + 17) { n++; break; } const s = Math.hypot(vx, vy, vz), t = n * DT, late = first < 0 ? Math.min(1, t / 0.28) : 0; vx -= DRAG * s * vx * DT; vy -= (DRAG * s * vy + G + (first < 0 ? m.dip : 0)) * DT; vz -= DRAG * s * vz * DT; vx += sw * late * DT; x += vx * DT; y += vy * DT; z += vz * DT;
      if (y < R && vy < 0) { y = R + (R - y) * 0.5; bounces.push((n + 1) * DT); if (first < 0) { first = (n + 1) * DT; const steep = Math.min(1, -vy / 9), e = (quick ? 0.55 : 0.60) + 0.13 * (pitch.bounce - 0.5) + m.lift - (m.skid ? 0.10 : 0) - 0.05 * steep; vy = -vy * e; const keep = (quick ? 0.83 : 0.80) + 0.07 * pitch.pace + (m.skid ? 0.06 : 0); vz *= keep; vx = vx * keep + (Math.tan((nip * Math.PI) / 180) * vz); } else { vy = -vy * 0.45; vz *= 0.8; vx *= 0.8; } }
    }
    return { at: a, n, bounce: first < 0 ? 9 : first, bounces, swung: 0, turned: nip, speed: d.speed };
  };
  /* Aim until it pitches where it should: a full toss is aimed at the ground behind the stumps. */
  const tt = dz / (d.speed * 0.955); let up = (R - d.from[1] + 0.5 * (G + m.dip) * tt * tt) / tt, across = (tx - d.from[0]) / tt, p!: Path; for (let i = 0; i < 9; i++) { const vz = Math.sqrt(Math.max(1, d.speed * d.speed - up * up - across * across)); p = sim([across, up, vz]); const b = p.bounce > 8 ? [across * 0, 0, STUMPS + 17] : pos(p, p.bounce), ex = tx - b[0]!, ez = tz - b[2]!; if (Math.abs(ex) < 0.004 && Math.abs(ez) < 0.012) break; const T = Math.min(p.bounce, 1); across += ex / T; up += ((ez / d.speed) * (Math.abs(up) + 0.5 * (G + m.dip) * T * 2)) / T * 0.92 * (0.5 + 0.5 * Math.min(1, T * 2)); }
  p.swung = Math.abs(sw) < 0.05 ? 0 : pos(p, p.bounce)[0] - (d.from[0] + ((p.at[3]! - p.at[0]!) / DT) * p.bounce); return p;
}
/** Where the bowler lets go: over the wicket, or round it. */
export const hand = (p: Pick<Player, "how" | "leftArm">, round = false): P3 => { const s = (p.leftArm ? -1 : 1) * (round ? -1 : 1), base = p.leftArm ? 0.26 : -0.26; return [s * 0.78 + base * (round ? 1 : 1), spins(p.how) ? 2.16 : 2.22, -CREASE + (spins(p.how) ? 0.10 : 0.12)]; };

/* ------------------------------------------------ the stroke ------------------------------------------------ */
/** Where the ball is when it reaches the batter: `off` metres to his off side of middle stump, `y` high, at the line of the popping crease. */
export interface Read { off: number; y: number; /** Full, good or short, seen from the batter. */ length: number; quick: boolean; t: number; speed: number; toss: boolean }
export const read = (p: Path, left: boolean, how: Bowl): Read => { const t = passes(p, CREASE - 0.1), b = pos(p, t), v = vel(p, t), z = p.bounce > t ? CREASE : pos(p, p.bounce)[2]; return { off: b[0] * (left ? -1 : 1), y: b[1], length: STUMPS - z, quick: !spins(how), t, speed: Math.hypot(...v), toss: p.bounce > t }; };
/** Short enough to go back to. */
export const short = (b: Read) => !b.toss && (b.quick ? b.length > 7.6 || b.y > 0.98 : b.length > 5.4 || b.y > 0.95);
/** The direction a batter would naturally hit this ball, in degrees from straight back over the bowler: + off side, - leg side; and how far he can stray from it. */
export function natural(b: Read): [number, number] { if (short(b)) return b.off > 0.30 ? [86, 62] : b.off > 0.10 ? [30, 105] : [-72, 88]; return b.off > 0.42 ? [62, 60] : b.off > 0.16 ? [36, 72] : b.off > -0.10 ? [4, 78] : [-62, 72]; }
/** Far from the body only the strokes that go out there reach the ball: nobody drives a very wide one straight, or cuts one that comes at his legs. Gives the nearest direction that can be played. */
export function within(b: Read, dir: number, loft: boolean): number {
  let a = ((dir + 540) % 360) - 180; const s = short(b), o = b.off, to = (lo: number, hi: number) => Math.max(lo, Math.min(hi, a));
  if (o > 0.80) return a < -100 ? 125 : to(s ? 66 : loft ? 98 : o > 1 ? 113 : 66, 125); // wide outside off: square of the wicket
  if (o < -0.30 && a > 55) a = a > 150 ? -150 : 55; else if (o < (s ? 0.08 : 0.20) && a > 105) a = a > 150 ? -150 : 105;
  if (s && !loft && o < -0.60 && a < -25) a = Math.min(a, -114); // behind his legs: helped on its way
  return o < -0.85 ? to(-150, 10) : a;
}
/** Farther than this no bat gets, whatever the stroke. */
export const beyond = (b: Read): boolean => b.off > 1.15 || b.off < -1.0;
/** Which stroke sends this ball there. */
export function choose(b: Read, dir: number, loft: boolean): ShotName {
  const a = ((dir + 540) % 360) - 180, s = short(b);
  if (loft) { if (s) return b.y > 1.32 && a < -20 ? "hook" : b.off < -0.55 && a < -20 ? "whip" : a < -22 ? "pullup" : a > 62 ? "upper" : b.y > 1.05 && a < 25 ? "pullup" : a > 25 ? "loftoff" : "loft"; return a > 24 ? (a > 95 && b.off > 0.25 ? "upper" : "loftoff") : a < -62 ? "whip" : a < -18 ? "lofton" : "loft"; }
  if (s) return b.y > 1.32 && a < -20 ? "hook" : a < -112 ? "glance" : a < -30 ? "pull" : a < 58 ? "punch" : a < 122 ? "cut" : "late"; return a < -104 ? "glance" : a < -46 ? (!b.quick && b.length > 2.6 && b.y < 0.75 ? "sweep" : "flick") : a < -16 ? "on" : a < 20 ? "straight" : a < 62 ? "cover" : a < 112 ? "square" : "late";
}
/** Where the batter means to hit when he only presses the button: the natural line, or the biggest gap near it. */
export const LOFTED: ReadonlySet<ShotName> = new Set(["loft", "loftoff", "lofton", "upper", "hook", "pullup", "whip"]);

export interface Swing { shot: ShotName; dir: number; loft: boolean; /** Seconds late (+) or early (-). */ late: number; /** How far the ball is from the middle of the blade, across it, in metres (skill, deception, a bad choice of stroke). */ off: number; power: number; /** Swing speed of a ground stroke: 1 as hard as he can, 0.4 a push into a gap. */ hard?: number }
export type Meet = "middle" | "good" | "thin" | "edge" | "inside" | "top" | "miss";
export interface Hit { how: Meet; v: P3; /** 1 out of the middle. */ q: number; speed: number; up: number; dir: number }
/** Half-width of the time in which a swing still finds the ball, for the four levels. */
export const WINDOW = [0.138, 0.102, 0.081, 0.066] as const;
/** Bat meets ball. `win` is the time window, `at` the spot. */
export function meet(s: Swing, b: Read, win: number, left: boolean, r: Rnd): Hit {
  const e = s.late / win, x = s.off / 0.095, miss: Hit = { how: "miss", v: [0, 0, 0], q: 0, speed: 0, up: 0, dir: 0 }, side = left ? -1 : 1, out = (how: Meet, q: number, speed: number, up: number, dir: number): Hit => { const a = (dir * Math.PI) / 180, u = (up * Math.PI) / 180, h = Math.cos(u) * speed; return { how, q, speed, up, dir, v: [Math.sin(a) * h * side, Math.sin(u) * speed, -Math.cos(a) * h] }; };
  const bad = Math.hypot(e * 0.92, x); if (Math.abs(e) > 1 || bad > 1.12) return miss; const in_ = b.speed;
  /* The rim of the window is the rim of the bat. */
  if (bad > 0.80) { const k = r(), late = e > 0 || (Math.abs(e) < 0.3 && x > 0); if (s.shot === "sweep" || s.shot === "pull" || s.shot === "pullup" || s.shot === "hook" || s.shot === "whip") return k < 0.55 ? out("top", 0.15, 13 + r() * 9, 52 + r() * 22, s.dir * 0.4 - 60 - r() * 90) : out("inside", 0.2, 9 + r() * 7, -8, -60 - r() * 80); return late ? (k < 0.72 ? out("edge", 0.12, in_ * (0.55 + r() * 0.22), 2 + r() * 14, 146 + r() * 26) : out("edge", 0.18, in_ * 0.5 + 4, 8 + r() * 24, 108 + r() * 30)) : k < 0.55 ? out("inside", 0.18, 8 + r() * 8, -10 + r() * 6, -95 - r() * 60) : out("top", 0.2, 15 + r() * 7, 40 + r() * 24, s.dir * 0.5 - 30 * r()); }
  const q = Math.max(0, 1 - Math.pow(bad / 0.86, 1.65)), dirn = s.dir + e * 21 + gauss(r) * (2.2 + 9 * (1 - q)), pw = 0.80 + 0.32 * s.power;
  if (s.loft) { const off = 1 - q, up = s.shot === "upper" ? 34 + gauss(r) * 5 : 33 + gauss(r) * (2.0 + off * 11) + (e < 0 ? off * 16 : -off * 9), sp = (19.6 + 16.9 * Math.pow(q, 1.05) + Math.min(2.2, in_ * 0.045)) * pw * (s.shot === "upper" ? 0.90 : 1); return out(q > 0.84 ? "middle" : q > 0.45 ? "good" : "thin", q, sp, Math.max(12, Math.min(68, up)), dirn); }
  if (s.shot === "defend" || s.shot === "block") return out("good", q, 2.5 + r() * 4 + (1 - q) * 5, -14 + r() * 6, s.dir + gauss(r) * 25);
  const fine = s.shot === "late" || s.shot === "glance", sp = fine ? in_ * (0.62 + 0.25 * q) * (0.75 + 0.25 * (s.hard ?? 1)) : (11 + 21.5 * Math.pow(q, 1.05)) * (0.88 + 0.18 * s.power) * (0.36 + 0.64 * (s.hard ?? 1)), up = -5 + gauss(r) * 1.6 + (1 - q) * (e < 0 ? 26 : 13) * r() * 1.4; return out(q > 0.84 ? "middle" : q > 0.45 ? "good" : "thin", q, sp, up, dirn);
}
/** The ball across the field until it stops or leaves: carries, bounces, rolls. `rope(angle)` is the distance of the boundary from the middle of the field in a direction. */
export interface Roll extends Path { /** Second it crosses the rope, and whether it had touched the grass. */ over: number; six: boolean; /** Second it hits the ground for the first time. */ down: number }
export function travel(from: P3, v: P3, air: Air, rope: (x: number, z: number) => number, long = 14): Roll {
  const N = Math.ceil(long / DT), a = new Float32Array(N * 3); let [x, y, z] = from, [vx, vy, vz] = v, n = 0, over = -1, down = -1, rolling = false, six = false; const bounces: number[] = [], hold = 1.9 + 2.4 * air.slow;
  for (; n < N; n++) {
    a[n * 3] = x; a[n * 3 + 1] = y; a[n * 3 + 2] = z; const s = Math.hypot(vx, vy, vz), t = n * DT; if (over < 0 && rope(x, z) > -0.08) { over = t; six = down < 0 && y > 0; } if (over >= 0 && t > over + 1.6) { n++; break; } if (rolling && s < 0.12) { n++; break; }
    if (rolling) { const h = Math.hypot(vx, vz) || 1, k = Math.max(0, h - (hold + DRAG * 0.6 * h * h) * DT) / h; vx *= k; vz *= k; vy = 0; y = R; } else { vx -= (DRAG * s * (vx - air.wind[0] * 0.6)) * DT; vz -= (DRAG * s * (vz - air.wind[1] * 0.6)) * DT; vy -= (DRAG * s * vy + G) * DT; }
    x += vx * DT; y += vy * DT; z += vz * DT;
    if (!rolling && y < R && vy < 0) { y = R; if (down < 0) down = (n + 1) * DT; bounces.push((n + 1) * DT); const up = -vy * (0.44 - 0.12 * air.slow), flat = Math.min(1, Math.hypot(vx, vz) / (-vy * 4 + 0.1)), keep = 0.80 - 0.10 * air.slow + 0.12 * flat; if (up < 0.55) { rolling = true; vy = 0; vx *= 0.96; vz *= 0.96; } else { vy = up; vx *= keep; vz *= keep; } }
  }
  return { at: a, n, bounce: down, bounces, swung: 0, turned: 0, speed: Math.hypot(...v), over, six, down: down < 0 ? n * DT : down };
}
/** Would the ball have hit the wicket? */
export const hitsWicket = (p: Path): boolean => { const b = pos(p, passes(p, STUMPS)); return Math.abs(b[0]) < HALF + R * 0.9 && b[1] < TALL + R * 0.7; };
/** Leg before: pitched in line or outside off, met in line, going on to hit. Umpires give the batter the close ones. */
export function lbw(p: Path, left: boolean, at: P3): { out: boolean; why: "leg" | "line" | "missing" | "high" | "out"; close: number } {
  const off = left ? -1 : 1, b = p.bounce < 8 ? pos(p, p.bounce)[0] * off : 0, w = pos(p, passes(p, STUMPS)), wx = Math.abs(w[0]); if (b < -(HALF + R)) return { out: false, why: "leg", close: 0.3 }; if (Math.abs(at[0]) > HALF + R * 0.5) return { out: false, why: "line", close: 0.4 }; if (w[1] > TALL + 0.01) return { out: false, why: "high", close: Math.max(0, 1 - (w[1] - TALL) * 4) }; if (wx > HALF + 0.005) return { out: false, why: "missing", close: Math.max(0, 1 - (wx - HALF) * 6) }; return { out: true, why: "out", close: 1 };
}
/** Too far to reach: beyond the wide line on the off side, down the leg side past the pads, or over his head. */
export const isWide = (b: Read, moved: number) => b.off > 0.92 + moved || b.off < -0.42 + Math.min(0, moved) || b.y > 2.05;
