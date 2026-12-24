import * as THREE from "three";
import type { V3 } from "../../engine/body";
import type { Actor, Cast } from "./cast";
import { CREASE, STUMPS } from "./ball";
import type { Live } from "./live";
/* The television side: where the cameras stand, how they follow, cuts and slow-motion replays. */
export interface View { eye: V3; at: V3; fov: number; /** How quickly the picture goes there: 0 cuts. */ lag?: number; roll?: number; /** A new name here cuts. */ cut?: string }
export type Shot = (t: number, dt: number) => View;
const mix = (a: number, b: number, k: number) => a + (b - a) * k, ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
export class TV {
  shot: Shot | null = null; t = 0; private eye = new THREE.Vector3(0, 30, 80); private at = new THREE.Vector3(); private ve = new THREE.Vector3(); private va = new THREE.Vector3(); private fov = 40; private vf = 0; private cutNow = true; id = ""; private last = ""; private wob = 0; /** Screens that are not wide need more height of view. */ wide = 1; far = 1600; hand = 0;
  constructor(public cam: THREE.PerspectiveCamera, private inside: (x: number, z: number) => number) {}
  /** Changes the picture; `glide` seconds of following instead of a cut. */
  to(id: string, s: Shot, glide = false) { this.id = id; this.shot = s; this.t = 0; this.last = ""; if (!glide) this.cutNow = true; }
  get pos(): V3 { return [this.eye.x, this.eye.y, this.eye.z]; }
  update(dt: number) {
    if (!this.shot) return; this.t += dt; const v = this.shot(this.t, dt); if ((v.cut ?? "") !== this.last) { this.last = v.cut ?? ""; this.cutNow = true; } const asp = this.cam.aspect, fit = asp < 1.5 ? 1.5 / Math.max(0.5, asp) : 1, f = Math.min(88, (2 * Math.atan(Math.tan((v.fov * Math.PI) / 360) * Math.min(1.9, fit)) * 180) / Math.PI); let [ex, ey, ez] = v.eye; const out = this.inside(ex, ez); if (out > 5.5 && ey < 14) { const r = Math.hypot(ex, ez), k = (r - (out - 5.5)) / r; ex *= k; ez *= k; } ey = Math.max(0.12, ey); const lag = v.lag ?? 0;
    if (this.cutNow || lag <= 0) { this.eye.set(ex, ey, ez); this.at.set(...v.at); this.fov = f; this.ve.set(0, 0, 0); this.va.set(0, 0, 0); this.vf = 0; this.cutNow = false; }
    else { /* critically damped: starts and stops softly, never swings past */ const w = 2 / lag, e = Math.exp(-w * dt), one = (cur: number, vel: number, goal: number): [number, number] => { const d = cur - goal, q = (vel + w * d) * dt; return [goal + (d + q) * e, (vel - w * q) * e]; }; for (const k of ["x", "y", "z"] as const) { [this.eye[k], this.ve[k]] = one(this.eye[k], this.ve[k], k === "x" ? ex : k === "y" ? ey : ez); const w2 = 2 / (lag * 0.62), e2 = Math.exp(-w2 * dt), g = v.at[k === "x" ? 0 : k === "y" ? 1 : 2], d = this.at[k] - g, q = (this.va[k] + w2 * d) * dt; this.at[k] = g + (d + q) * e2; this.va[k] = (this.va[k] - w2 * q) * e2; } [this.fov, this.vf] = one(this.fov, this.vf, f); }
    const c = this.cam; this.wob += dt; const h = this.hand * 0.012; c.position.copy(this.eye); if (h) c.position.add(new THREE.Vector3(Math.sin(this.wob * 1.3) * h, Math.sin(this.wob * 1.7 + 1) * h, 0)); c.up.set(Math.sin(v.roll ?? 0), Math.cos(v.roll ?? 0), 0); c.lookAt(this.at); if (Math.abs(c.fov - this.fov) > 0.001 || c.far !== this.far) { c.fov = this.fov; c.near = 0.12; c.far = this.far; c.updateProjectionMatrix(); } c.updateMatrixWorld();
  }
}

/** Behind the batter, for batting. `high` when a keeper crouches in front. */
export const batView = (l: Live): Shot => { const h = l.left ? -1 : 1, near = l.keeper.home[1] < STUMPS + 4; return (t) => ({ eye: [0.42 * h, near ? 3.0 : 2.25, CREASE + (near ? 7.4 : 5.9) - ease(t / 6) * 0.35], at: [0.10 * h, near ? 0.72 : 0.86, -3.2], fov: near ? 35 : 37, lag: 0.5 }); };
/** High behind the bowler, for bowling: the picture everybody knows from television. */
export const bowlView = (l: Live): Shot => { const b = l.bowlerMan.p.leftArm ? -1 : 1; return (t) => ({ eye: [-1.05 * b, 6.9 - ease(t / 5) * 0.4, -46 + ease(t / 5) * 1.8], at: [0.05 * b, 0.35, 4.6], fov: 13.6, lag: 0.6 }); };
/** Beside a man who waits for the ball: low, wide enough to see it come down. */
export function catchCam(spot: [number, number], s: 1 | -1, dist = 10.2) { const dx = -spot[0], dz = CREASE - spot[1], g = Math.atan2(dx, dz) + 0.78 * s * (spot[0] * (spot[1] < 0 ? 1 : -1) > 0 ? 1 : -1), eye: V3 = [spot[0] + Math.sin(g) * dist, 1.05, spot[1] + Math.cos(g) * dist]; return (b: V3, m: [number, number] = spot): View => ({ eye, at: [m[0] * 0.8 + b[0] * 0.2, 1.2 + Math.min(2.7, Math.max(0, b[1] - 1.4) * 0.42), m[1] * 0.8 + b[2] * 0.2], fov: 43, lag: 0.2 }); }
/** Goes with the ball as television does: from a tower behind the stumps the lens pans and pulls in, so ball and fielder are always large. A catch in the deep is shown from beside
    the catcher, a tight run-out from beside the crease. */
export function follow(l: Live, ball: () => V3, from: V3): Shot {
  const v = l.swing?.hit?.v ?? [0, 0, -1], len = Math.hypot(v[0], v[2]) || 1, uz = v[2] / len, here = from[2] > 0 ? 1 : -1, S = uz > (here > 0 ? 0.3 : -0.25) ? -1 : 1 /* end of the camera */, old: V3 = [...l.contact], sp: V3 = [0, 0, 0]; let z0 = 0, close: ReturnType<typeof catchCam> | null = null, tight = false, wideNow = 12;
  return (t, dt) => {
    const b = ball(), k = Math.min(1, dt * 9); for (let i = 0; i < 3; i++) { const w = Math.max(-45, Math.min(45, (b[i]! - old[i]!) / Math.max(dt, 1e-3))); sp[i] = sp[i]! + (w - sp[i]!) * k; old[i] = b[i]!; }
    const j = l.plan, air = j && (j.kind === "catch" || j.kind === "divecatch"); if (!close && air && l.fielder && t > 0.9 && j.at - l.t < 1.15 && j.at - l.t > 0.35 && l.fielder.role === "field") close = catchCam(j.spot, 1);
    if (close) { const m = l.fielder ?? l.catcher, fly = !l.holder && !l.result; if (l.result || fly || (l.holder && l.holder === m && !l.flying)) return { ...close(b, m ? [m.x, m.z] : undefined), cut: "catch" }; close = null; }
    if (l.flying && l.running && l.flying.t1 - l.t < 0.45 && t > 1) { const e = l.flying.end, r = [l.a, l.b].map((q) => (q.end === e ? (l.a.s > 0.5 ? 9 : q.s * 17) : (1 - q.s) * 17)); if (Math.min(...r) < 6.5) tight = true; } if (tight && (l.result || l.flying || l.running)) { const e = l.brk ? l.brk.end : l.flying ? l.flying.end : l.holder && l.holder.z < 0 ? 0 : 1, zz = e ? CREASE : -CREASE; return { eye: [9.2 * (l.left ? -1 : 1), 1.45, zz - (e ? 0.5 : -0.5)], at: [0, 0.8, zz + (e ? -0.5 : 0.5)], fov: 31, lag: 0.3, cut: "tight" }; }
    z0 = here === S ? ease(t / 1.3) : 1; const E: V3 = [mix(from[0], from[0] * 0.3, z0), mix(from[1], 8.4, z0), mix(from[2], S * (CREASE + 15), z0)], tz = 0.24, at: V3 = [b[0] + sp[0] * tz, 0, b[2] + sp[2] * tz], d = Math.max(6, Math.hypot(at[0] - E[0], at[2] - E[2])), y = Math.max(0, b[1] + sp[1] * tz * 0.8); const want = l.flying ? 13 : Math.max(10.5, y * 1.25 + 8.5, 24 - t * 9); wideNow += (want - wideNow) * Math.min(1, dt * 4);
    const zoom = Math.max(6.5, Math.min(40, (2 * Math.atan(wideNow / (2 * Math.hypot(d, y - E[1])) ) * 180) / Math.PI)); at[1] = Math.max(1.0, y - wideNow * 0.14); if (l.flying) { const e = l.flying.end ? STUMPS : -STUMPS; at[0] *= 0.8; at[2] = at[2] * 0.8 + e * 0.2; }
    return { eye: E, at, fov: here === S ? mix(37, zoom, ease(t / 0.9)) : zoom, lag: 0.38, cut: here === S ? "" : "end" };
  };
}
/** Where somebody will be in `s` seconds: people walk straight to where they want to go. */
const soon = (a: Actor, s: number): [number, number] => { const h = a.p.world(a.p.body.hip), g = a.go; if (!g) return [h[0], h[2]]; const dx = g.x - h[0], dz = g.z - h[2], d = Math.hypot(dx, dz), k = d > 0.01 ? Math.min(1, (g.v * s) / d) : 0; return [h[0] + dx * k, h[2] + dz * k]; };
/** The best of some directions to look at `w` from. Nobody stands in between, now or while the picture lasts: whoever would come near the lens counts by how much of it he fills.
    `front`: where the face is, so that it stays in the picture. */
function open(w: V3, d: number, yaw: number, people: Actor[], self: Actor | null = null, front: number | null = null) {
  const when = Array.from({ length: 13 }, (_, i) => i * 0.2), all = people.filter((p) => p.p.on && p !== self).map((p) => when.map((s) => soon(p, s))), mid = when.map((s): [number, number] => (self ? soon(self, s) : [w[0], w[2]])); let best = 1e9, y0 = yaw;
  for (const q of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.25, -1.25, 1.6, -1.6, 2, -2]) {
    const y = yaw + q, ux = Math.sin(y), uz = Math.cos(y), turned = front === null ? 0 : Math.abs(Math.atan2(Math.sin(y - front), Math.cos(y - front))); let k = Math.abs(q) * 0.12 + Math.max(0, turned - 1.1) * 1.5;
    for (const at of all) at.forEach((h, i) => { const c = mid[i]!, rx = h[0] - c[0], rz = h[1] - c[1], t = rx * ux + rz * uz, r = d - t, off = Math.abs(rx * uz - rz * ux); if (t < 0.3 || r < -0.7) return; const near = Math.max(0.25, r); k += 0.4 * Math.min(1, Math.max(0, (near * 0.52 + 0.4 - off) / 0.8)) * Math.min(3, 0.7 / near) * (off < 0.8 ? 1 : 0.4); });
    if (k < best) { best = k; y0 = y; }
  }
  return y0;
}
/** Nobody walks into the lens: the camera gives way. */
function aside(e: V3, people?: Actor[], self?: Actor): V3 { if (people) for (const p of people) { if (!p.p.on || p === self) continue; const h = p.p.world(p.p.body.hip), dx = e[0] - h[0], dz = e[2] - h[2], d = Math.hypot(dx, dz); if (d < 1.9) { const k = (1.9 - d) / Math.max(0.05, d); e[0] += dx * k; e[2] += dz * k; } } return e; }
/** Close on one person: from a little below the eyes, drifting. `clear`: people who must not stand in the way. */
export const face = (a: Actor, o: { dist?: number; side?: number; high?: number; fov?: number; drift?: number; at?: number; clear?: Actor[] } = {}): Shot => {
  let sd = o.side ?? 0.45, seen = !o.clear, yaw = 1e9; return (t, dt) => { const p = a.p, w = p.world(p.body.hip), d = (o.dist ?? 3.4) - t * 0.06; if (yaw > 1e8) yaw = p.yaw; else yaw += Math.atan2(Math.sin(p.yaw - yaw), Math.cos(p.yaw - yaw)) * Math.min(1, dt * 0.5); /* the man turns, the camera only drifts after him */ if (!seen) { seen = true; sd = open(w, d, yaw + sd, o.clear!, a, Math.abs(sd) > 1.5 ? null /* meant from behind */ : yaw) - yaw; } const y = yaw + sd + t * (o.drift ?? 0.05); return { eye: aside([w[0] + Math.sin(y) * d, (o.high ?? 1.45), w[2] + Math.cos(y) * d], o.clear, a), at: [w[0], o.at ?? 1.32, w[2]], fov: o.fov ?? 30, lag: 0.35 }; };
};
/** Two or more people together. */
export const group = (list: () => V3[], o: { dist?: number; yaw?: number; fov?: number; high?: number; clear?: Actor[] } = {}): Shot => { let yaw = o.yaw ?? 0.6, seen = !o.clear; return (t) => { const l = list(), c: V3 = [0, 0, 0]; for (const p of l) { c[0] += p[0] / l.length; c[2] += p[2] / l.length; } const d = o.dist ?? 6.5; if (!seen) { seen = true; yaw = open(c, d, yaw, o.clear!); } const y = yaw + t * 0.05; return { eye: aside([c[0] + Math.sin(y) * d, o.high ?? 1.7, c[2] + Math.cos(y) * d], o.clear), at: [c[0], 1.1, c[2]], fov: o.fov ?? 32, lag: 0.5 }; }; };
/** Side on to the pitch, low: for run-outs, stumpings, replays. */
export const side = (l: Live, end: 0 | 1 = 1, s = 1): Shot => { void l; return (t) => ({ eye: [9.5 * s, 1.5 + t * 0.03, end ? CREASE - 0.4 : -CREASE + 0.4], at: [0, 0.75, end ? CREASE + 0.5 : -CREASE - 0.5], fov: 27, lag: 0.4 }); };
/** From the turf behind the stumps up the pitch. */
export const stumpCam = (end: 0 | 1 = 1): Shot => () => ({ eye: [0.55, 0.42, end ? STUMPS + 2.6 : -STUMPS - 2.6], at: [0, 0.75, end ? 0 : 0], fov: 46 });
/** Slowly round the whole ground from above. It may last for minutes, while somebody chooses a team or waits for the rain to pass: the height settles after a few metres. */
export const sweep = (top: number, start = 0.7, speed = 0.05, low = false): Shot => (t) => { const a = start + t * speed, r = low ? 40 : 62, by = (m: number) => m * (1 - Math.exp((-t * 0.4) / m)); return { eye: [Math.sin(a) * r, low ? 9 + by(7) : Math.min(34, top * 0.75) + 4 - by(6), Math.cos(a) * r], at: [-Math.sin(a) * 14, low ? 7 : 4, -Math.cos(a) * 14], fov: 58, lag: 0.8 }; };
/** Into the stands: a block of people from close by, slowly along the row. */
export const crowd = (seat: V3, dir = 1): Shot => { const d = Math.hypot(seat[0], seat[2]) || 1, ux = seat[0] / d, uz = seat[2] / d, px = -uz, pz = ux; return (t) => { const s = (t * 0.9 - 1) * dir; return { eye: [seat[0] - ux * 19 + px * s * 1.6, Math.max(2.2, seat[1] - 1.2), seat[2] - uz * 19 + pz * s * 1.6], at: [seat[0] + px * s, seat[1] + 1.3, seat[2] + pz * s], fov: 25, lag: 0.4 }; }; };
export const midPitch = (yaw = 0.5, dist = 7, fov = 32): Shot => (t) => ({ eye: [Math.sin(yaw + t * 0.03) * dist, 1.65, Math.cos(yaw + t * 0.03) * dist], at: [0, 1.15, 0], fov, lag: 0.6 });

/* ------------------------------------------------ replays ------------------------------------------------ */
/** Keeps the last seconds of every body and the ball, so any ball can be shown again from any camera at any speed. */
export class Tape {
  private rows: Float32Array[] = []; private meta: Float32Array[] = []; private times = new Float64Array(0); private head = 0; private count = 0; private acc = 0; playing = false; private pt = 0; private p0 = 0; private p1 = 0; speed = 0.35; ball: V3 = [0, 0, 0]; end: (() => void) | null = null; broken: [number, number] = [-1, -1];
  constructor(private cast: Cast, private data: Float32Array, private stride: number, private cap = 270, private hz = 30) {}
  /** Low graphics keep no tape. */
  size(frames: number) { this.cap = frames; this.rows = []; this.meta = []; this.times = new Float64Array(frames); this.clear(); }
  clear() { this.head = 0; this.count = 0; this.acc = 1; }
  record(dt: number, t: number, ball: V3) {
    if (!this.cap || this.playing) return; this.acc += dt; if (this.acc < 1 / this.hz) return; this.acc = Math.min(this.acc - 1 / this.hz, 1 / this.hz); const i = this.head, n = this.cast.all.length; const r = (this.rows[i] ??= new Float32Array(this.stride * n)), m = (this.meta[i] ??= new Float32Array(n * 6 + 3)); this.cast.all.forEach((a, k) => { const at = a.p.row * this.stride; r.set(this.data.subarray(at, at + this.stride), k * this.stride); m[k * 6] = a.p.x; m[k * 6 + 1] = a.p.z; m[k * 6 + 2] = a.p.body.hip[1]; m[k * 6 + 3] = a.p.on ? 1 : 0; m[k * 6 + 4] = a.p.yaw; }); m.set(ball, n * 6); this.times[i] = t; this.head = (i + 1) % this.cap; this.count = Math.min(this.cap, this.count + 1);
  }
  private idx(k: number) { return (this.head - this.count + k + this.cap * 2) % this.cap; }
  get from() { return this.count ? this.times[this.idx(0)]! : 0; } get to() { return this.count ? this.times[this.idx(this.count - 1)]! : 0; }
  start(a: number, b: number, speed: number, end: () => void) { if (this.count < 10) return false; this.p0 = Math.max(a, this.from); this.p1 = Math.min(b, this.to); if (this.p1 - this.p0 < 0.3) return false; this.pt = this.p0; this.speed = speed; this.end = end; this.playing = true; return true; }
  stop() { if (!this.playing) return; this.playing = false; const e = this.end; this.end = null; e?.(); }
  get now() { return this.pt; }
  /** One step of the replay: writes the bodies as they were. Returns false when it is over. */
  play(dt: number, slow = 1): boolean {
    this.pt += dt * this.speed * slow; if (this.pt >= this.p1) { this.stop(); return false; } let lo = 0, hi = this.count - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.times[this.idx(m)]! <= this.pt) lo = m; else hi = m; } const A = this.idx(lo), Bi = this.idx(hi), ta = this.times[A]!, tb = this.times[Bi]!, k = tb > ta ? Math.max(0, Math.min(1, (this.pt - ta) / (tb - ta))) : 0, ra = this.rows[A]!, rb = this.rows[Bi]!, ma = this.meta[A]!, mb = this.meta[Bi]!, n = this.cast.all.length;
    for (let i = 0; i < n; i++) { const a = this.cast.all[i]!.p, at = a.row * this.stride, o = i * this.stride; const jump = Math.hypot(ma[i * 6]! - mb[i * 6]!, ma[i * 6 + 1]! - mb[i * 6 + 1]!) > 1.2, u = jump ? 0 : k; for (let e = 0; e < this.stride; e++) this.data[at + e] = ra[o + e]! + (rb[o + e]! - ra[o + e]!) * u; }
    for (let e = 0; e < 3; e++) this.ball[e] = ma[n * 6 + e]! + (mb[n * 6 + e]! - ma[n * 6 + e]!) * k; this.where = ma; return true;
  }
  /** For the drawing: place, hip height and presence of the person in a bone row. */
  at(row: number): [number, number, number, number] { const m = this.where, i = this.cast.all.findIndex((a) => a.p.row === row); return m && i >= 0 ? [m[i * 6]!, m[i * 6 + 2]!, m[i * 6 + 1]!, m[i * 6 + 3]!] : [0, 1, 0, 0]; }
  where: Float32Array | null = null;
  /** World place of someone in the replayed moment. */
  place(i: number): V3 { const m = this.where; return m ? [m[i * 6]!, m[i * 6 + 2]!, m[i * 6 + 1]!] : [0, 1, 0]; }
}
