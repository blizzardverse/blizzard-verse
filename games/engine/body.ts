import info from "./people.json";
/* Real people on a skeleton of 41 bones. A movement comes either from goals (where hips, hands, feet, bat and eyes should be; the joints follow)
   or from a recording. Both end up as one turn per bone, so they mix. Metres; a person stands on the origin and looks along +z; the left hand is at +x.
   Every bone's turn is measured in world axes against the rest pose: no turn at all is the pose the models were made in. */
export type V3 = [number, number, number];
export const BONES = info.bones as string[], NB = BONES.length, B = Object.fromEntries(BONES.map((b, i) => [b, i])) as Record<string, number>;
const parentOf: Record<string, string> = { spine: "pelvis", spine1: "spine", spine2: "spine1", neck: "spine2", head: "neck", jaw: "head", lidL: "head", lidR: "head", eyeL: "head", eyeR: "head", lipL: "head", lipR: "head", hat: "head" };
for (const s of ["L", "R"]) Object.assign(parentOf, { [`clav${s}`]: "spine2", [`upTw${s}`]: `clav${s}`, [`arm${s}`]: `clav${s}`, [`fore${s}`]: `arm${s}`, [`foreTw${s}`]: `arm${s}`, [`hand${s}`]: `fore${s}`, [`fing${s}`]: `hand${s}`, [`fing2${s}`]: `fing${s}`, [`thumb${s}`]: `hand${s}`, [`thigh${s}`]: "pelvis", [`calf${s}`]: `thigh${s}`, [`foot${s}`]: `calf${s}`, [`toe${s}`]: `foot${s}` });
export const PARENT = BONES.map((b) => (parentOf[b] ? B[parentOf[b]!]! : -1)), REST = new Float32Array((info.rest as V3[]).flat()), OFF = new Float32Array(NB * 3);
for (let i = 0; i < NB; i++) for (let k = 0; k < 3; k++) OFF[i * 3 + k] = REST[i * 3 + k]! - (PARENT[i]! < 0 ? 0 : REST[PARENT[i]! * 3 + k]!);
/** Children after their parents. */
const ORDER = BONES.map((_, i) => i).sort((a, b) => depth(a) - depth(b)); function depth(i: number): number { return PARENT[i]! < 0 ? 0 : 1 + depth(PARENT[i]!); }
const PEL = B.pelvis!, SP = B.spine!, S1 = B.spine1!, S2 = B.spine2!, NE = B.neck!, HE = B.head!, JAW = B.jaw!, HAT = B.hat!, BAT = B.bat!;
const at = (b: number): V3 => [REST[b * 3]!, REST[b * 3 + 1]!, REST[b * 3 + 2]!];

/* ------------------------------------------------ small vector and turn maths, without garbage ------------------------------------------------ */
type A = Float32Array | Float64Array | Int16Array | number[]; const T = new Float64Array(64);
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const vec = { sub, dot, cross, norm, add };
/** out = a after b. */
export function qmul(a: A, ai: number, b: A, bi: number, o: A, oi: number) { const ax = a[ai]!, ay = a[ai + 1]!, az = a[ai + 2]!, aw = a[ai + 3]!, bx = b[bi]!, by = b[bi + 1]!, bz = b[bi + 2]!, bw = b[bi + 3]!; o[oi] = aw * bx + ax * bw + ay * bz - az * by; o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx; o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw; o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz; }
export function qrot(q: A, i: number, v: A | V3, vi = 0): V3 { const x = q[i]!, y = q[i + 1]!, z = q[i + 2]!, w = q[i + 3]!, a = v[vi]!, b = v[vi + 1]!, c = v[vi + 2]!, tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a); return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx]; }
/** Part of the way from turn a to turn b. */
export function qmix(a: A, ai: number, b: A, bi: number, k: number, o: A, oi: number) { const d = a[ai]! * b[bi]! + a[ai + 1]! * b[bi + 1]! + a[ai + 2]! * b[bi + 2]! + a[ai + 3]! * b[bi + 3]!, s = d < 0 ? -k : k, j = 1 - k, x = a[ai]! * j + b[bi]! * s, y = a[ai + 1]! * j + b[bi + 1]! * s, z = a[ai + 2]! * j + b[bi + 2]! * s, w = a[ai + 3]! * j + b[bi + 3]! * s, l = 1 / (Math.sqrt(x * x + y * y + z * z + w * w) || 1); o[oi] = x * l; o[oi + 1] = y * l; o[oi + 2] = z * l; o[oi + 3] = w * l; }
/** Yaw, then pitch (forwards), then roll (to the person's right). */
export function qeul(y: number, p: number, r: number, o: A, oi: number) { const a = Math.sin(y / 2), b = Math.cos(y / 2), c = Math.sin(p / 2), d = Math.cos(p / 2), e = Math.sin(r / 2), f = Math.cos(r / 2); /* Y * X * Z */ const x = b * c, yy = a * d, z = -a * c, w = b * d; o[oi] = x * f + yy * e; o[oi + 1] = yy * f - x * e; o[oi + 2] = w * e + z * f; o[oi + 3] = w * f - z * e; }
export function qaxis(ax: V3, ang: number, o: A, oi: number) { const s = Math.sin(ang / 2); o[oi] = ax[0] * s; o[oi + 1] = ax[1] * s; o[oi + 2] = ax[2] * s; o[oi + 3] = Math.cos(ang / 2); }
/** The turn that carries three right-angled axes onto three others. */
function qframe(x0: V3, y0: V3, z0: V3, x1: V3, y1: V3, z1: V3, o: A, oi: number) {
  const m = (r: number, c: number) => x1[r]! * x0[c]! + y1[r]! * y0[c]! + z1[r]! * z0[c]!, a = m(0, 0), b = m(1, 1), c = m(2, 2), t = a + b + c; let x, y, z, w;
  if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); w = 0.25 / s; x = (m(2, 1) - m(1, 2)) * s; y = (m(0, 2) - m(2, 0)) * s; z = (m(1, 0) - m(0, 1)) * s; } else if (a > b && a > c) { const s = 2 * Math.sqrt(1 + a - b - c); w = (m(2, 1) - m(1, 2)) / s; x = 0.25 * s; y = (m(0, 1) + m(1, 0)) / s; z = (m(0, 2) + m(2, 0)) / s; } else if (b > c) { const s = 2 * Math.sqrt(1 + b - a - c); w = (m(0, 2) - m(2, 0)) / s; x = (m(0, 1) + m(1, 0)) / s; y = 0.25 * s; z = (m(1, 2) + m(2, 1)) / s; } else { const s = 2 * Math.sqrt(1 + c - a - b); w = (m(1, 0) - m(0, 1)) / s; x = (m(0, 2) + m(2, 0)) / s; y = (m(1, 2) + m(2, 1)) / s; z = 0.25 * s; }
  const l = 1 / Math.hypot(x, y, z, w); o[oi] = x * l; o[oi + 1] = y * l; o[oi + 2] = z * l; o[oi + 3] = w * l;
}

/* ------------------------------------------------ goals ------------------------------------------------ */
/** What a moment of a movement looks like. Everything left out keeps its value from the pose it is based on. */
export interface Goal {
  /** Hips: place; yaw, pitch (forwards), roll. */ p?: V3; pr?: V3; /** Chest against the hips, head against the chest: yaw, pitch, roll. */ c?: V3; h?: V3;
  /** Wrists, and the way the elbows point (in the chest's space). */ lh?: V3; rh?: V3; le?: V3; re?: V3;
  /** Balls of the feet (height 0 is on the ground); foot yaw, pitch (heel up) and roll; how far the knee turns out. */ lf?: V3; rf?: V3; lt?: V3; rt?: V3; lk?: number; rk?: number;
  /** Which way the fingers and the palm of a hand look. Without it a hand simply carries on from the arm. */ lw?: [V3, V3] | null; rw?: [V3, V3] | null; /** Fingers: 0 open, 1 fist. */ lg?: number; rg?: number;
  /** Bat: top of the handle, the way the blade points, the way its face looks. */ g?: V3; d?: V3; f?: V3; /** Hands on the bat: 0 none, 1 both, 2 right only, 3 left only. */ hold?: number;
  /** Mouth open 0 to 1, smile -1 to 1. */ jaw?: number; smile?: number; /** A point to look at, and how much. */ look?: V3 | null; /** Shoulders lifted, and carried forwards. */ sh?: [number, number];
}
/** The same as numbers in a row, so that whole poses can be mixed and splined. */
const SLOT = { p: 0, pr: 3, c: 6, h: 9, lh: 12, rh: 15, le: 18, re: 21, lf: 24, rf: 27, lt: 30, rt: 33, lw: 36, rw: 42, lww: 48, rww: 49, lg: 50, rg: 51, lk: 52, rk: 53, jaw: 54, smile: 55, g: 56, d: 59, f: 62, look: 65, lookw: 68, sh: 69, hold: 71 } as const;
export const LEN = 72; export type Pose = Float32Array;
/** Standing still, arms hanging. */
export const HIP = REST[PEL * 3 + 1]!, BALL: V3 = at(B.toeL!), STAND: Pose = (() => { const o = new Float32Array(LEN); return set(o, { p: [0, HIP - 0.012, 0], pr: [0, 0, 0], c: [0, 0, 0], h: [0, 0, 0], lh: [0.275, 0.86, 0.06], rh: [-0.275, 0.86, 0.06], le: [0.35, 0, -1], re: [-0.35, 0, -1], lf: [0.13, 0, 0.12], rf: [-0.13, 0, 0.12], lt: [0, 0, 0], rt: [0, 0, 0], lk: 0, rk: 0, lg: 0.24, rg: 0.24, jaw: 0, smile: 0, g: [0, 1, 0.3], d: [0, -1, 0], f: [0, 0, 1], look: null, sh: [0, 0], hold: 0, lw: null, rw: null }); })();
function set(o: Pose, g: Goal): Pose {
  for (const k in g) {
    const v = g[k as keyof Goal]; if (v === undefined) continue;
    if (k === "lw" || k === "rw") { const w = k === "lw" ? SLOT.lww : SLOT.rww; if (v === null) o[w] = 0; else { const [a, b] = v as [V3, V3]; o.set(a, SLOT[k]); o.set(b, SLOT[k] + 3); o[w] = 1; } }
    else if (k === "look") { if (v === null) o[SLOT.lookw] = 0; else { o.set(v as V3, SLOT.look); o[SLOT.lookw] = 1; } }
    else if (typeof v === "number") o[SLOT[k as "lg"]] = v; else o.set(v as V3, SLOT[k as "p"]);
  } return o;
}
export const pose = (g: Goal, base: Pose = STAND): Pose => set(new Float32Array(base), g);
export const mixPose = (a: Pose, b: Pose, k: number, o: Pose = new Float32Array(LEN)): Pose => { for (let i = 0; i < LEN; i++) o[i] = a[i]! + (b[i]! - a[i]!) * k; o[SLOT.hold] = k < 0.5 ? a[SLOT.hold]! : b[SLOT.hold]!; return o; };
export const slot = (p: Pose, k: keyof typeof SLOT): V3 => { const i = SLOT[k]; return [p[i]!, p[i + 1]!, p[i + 2]!]; };
export const put = (p: Pose, g: Goal): Pose => set(p, g);
/** Moves everything that has a place, not only the hips. */
export function shift(p: Pose, x: number, y: number, z: number): Pose { const o = new Float32Array(p); for (const s of [SLOT.p, SLOT.lh, SLOT.rh, SLOT.lf, SLOT.rf, SLOT.g]) { o[s]! += x; o[s + 1]! += y; o[s + 2]! += z; } return o; }

/** A movement: seconds, pose and, where wanted, "stop" (comes to rest there) or "hit" (keeps its speed, no easing before it). */
export type Keys = [number, Pose, ("stop" | "hit" | undefined)?][];
/** Flows through the keys on a smooth curve (time-aware Catmull-Rom), so nothing halts at a key. Parts that do not move between two keys stay exactly where they are: planted feet do not slide. */
export function play(k: Keys, t: number, o: Pose = new Float32Array(LEN)): Pose {
  const n = k.length; if (t <= k[0]![0]) { o.set(k[0]![1]); return o; } if (t >= k[n - 1]![0]) { o.set(k[n - 1]![1]); return o; }
  let i = 0; while (t >= k[i + 1]![0]) i++; const [t1, b, m1] = k[i]!, [t2, c, m2] = k[i + 1]!, h = t2 - t1, u = (t - t1) / h, a = k[i - 1], d = k[i + 2], u2 = u * u, u3 = u2 * u, h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  for (let j = 0; j < LEN; j++) {
    const p1 = b[j]!, p2 = c[j]!, dv = p2 - p1; if (dv < 1e-5 && dv > -1e-5) { o[j] = p1; continue; }
    let v1 = 0, v2 = 0; const s = dv / h; if (a && m1 !== "stop") { const r = (p1 - a[1][j]!) / (t1 - a[0]); v1 = r * s <= 0 ? 0 : m1 === "hit" ? r : (r * h + s * (t1 - a[0])) / (h + t1 - a[0]); } if (d && m2 !== "stop") { const r = (d[1][j]! - p2) / (d[0] - t2); v2 = r * s <= 0 ? 0 : m2 === "hit" ? s * 1.15 : (s * (d[0] - t2) + r * h) / (d[0] - t2 + h); }
    /* never faster than three times the way itself: no overshoot */ const lim = 3 * Math.abs(s); v1 = Math.max(-lim, Math.min(lim, v1)); v2 = Math.max(-lim, Math.min(lim, v2)); o[j] = h00 * p1 + h10 * h * v1 + h01 * p2 + h11 * h * v2;
  }
  o[SLOT.hold] = u < 0.5 ? b[SLOT.hold]! : c[SLOT.hold]!; return o;
}

/* ------------------------------------------------ limbs in the rest pose ------------------------------------------------ */
interface Limb { a: number; b: number; c: number; l1: number; l2: number; d1: V3; d2: V3; n: V3; m1: V3; m2: V3 }
const limb = (a: number, b: number, c: number): Limb => { const S = at(a), E = at(b), W = at(c), d = norm(sub(W, S)), e = sub(E, S), p = add(e, d, -dot(e, d)), n = norm(cross(d, p)), d1 = norm(e), d2 = norm(sub(W, E)); return { a, b, c, l1: Math.hypot(...sub(E, S)), l2: Math.hypot(...sub(W, E)), d1, d2, n, m1: cross(n, d1), m2: cross(n, d2) }; };
const ARM = { L: limb(B.armL!, B.foreL!, B.handL!), R: limb(B.armR!, B.foreR!, B.handR!) }, LEG = { L: limb(B.thighL!, B.calfL!, B.footL!), R: limb(B.thighR!, B.calfR!, B.footR!) };
const HAND = info.hand as unknown as Record<"L" | "R", [V3, V3, V3]>, GRIP: [number, number] = [0.078, 0.031];
export const ARMLEN = ARM.L.l1 + ARM.L.l2;

/** One person's bones at one moment. */
export class Body {
  /** Turns, four numbers a bone. */ q = new Float32Array(NB * 4); /** Joints, three numbers a bone. */ p = new Float32Array(NB * 3); hip: V3 = [0, HIP, 0]; private wrist: Record<"L" | "R", V3 | null> = { L: null, R: null };
  constructor() { for (let i = 0; i < NB; i++) this.q[i * 4 + 3] = 1; this.fk(); }
  /** Joint places from the turns. */
  fk(from = 0) { const { p, q } = this; p[PEL * 3] = this.hip[0]; p[PEL * 3 + 1] = this.hip[1]; p[PEL * 3 + 2] = this.hip[2]; for (let j = from; j < NB; j++) { const i = ORDER[j]!, a = PARENT[i]!; if (a < 0) continue; const r = qrot(q, a * 4, OFF, i * 3); p[i * 3] = p[a * 3]! + r[0]; p[i * 3 + 1] = p[a * 3 + 1]! + r[1]; p[i * 3 + 2] = p[a * 3 + 2]! + r[2]; } return this; }
  joint(b: number): V3 { return [this.p[b * 3]!, this.p[b * 3 + 1]!, this.p[b * 3 + 2]!]; }
  /** A point fixed to a bone, given in the rest pose. */
  carry(b: number, rest: V3): V3 { const r = qrot(this.q, b * 4, sub(rest, at(b))); return [this.p[b * 3]! + r[0], this.p[b * 3 + 1]! + r[1], this.p[b * 3 + 2]! + r[2]]; }
  private place(b: number) { const a = PARENT[b]!, r = qrot(this.q, a * 4, OFF, b * 3); this.p[b * 3] = this.p[a * 3]! + r[0]; this.p[b * 3 + 1] = this.p[a * 3 + 1]! + r[1]; this.p[b * 3 + 2] = this.p[a * 3 + 2]! + r[2]; }
  /** Two bones from their joint to a point, the middle joint towards `pole`. Returns where the end really is. */
  private reach(L: Limb, to: V3, pole: V3): V3 {
    const S = this.joint(L.a), v = sub(to, S), len = Math.hypot(...v), far = Math.max(Math.abs(L.l1 - L.l2) + 0.03, Math.min(L.l1 + L.l2 - 0.0015, len)), d: V3 = len > 1e-6 ? [v[0] / len, v[1] / len, v[2] / len] : [0, -1, 0]; let n = cross(d, pole); const nl = Math.hypot(...n); n = nl > 1e-4 ? [n[0] / nl, n[1] / nl, n[2] / nl] : L.n; const u = cross(n, d) /* towards the pole */, x = (L.l1 * L.l1 - L.l2 * L.l2 + far * far) / (2 * far), h = Math.sqrt(Math.max(0, L.l1 * L.l1 - x * x)), e1 = norm([d[0] * x + u[0] * h, d[1] * x + u[1] * h, d[2] * x + u[2] * h]), E = add(S, e1, L.l1), W = add(S, d, far), e2 = norm(sub(W, E));
    qframe(L.d1, L.n, L.m1, e1, n, cross(n, e1), this.q, L.a * 4); qframe(L.d2, L.n, L.m2, e2, n, cross(n, e2), this.q, L.b * 4); this.p.set(E, L.b * 3); this.p.set(W, L.c * 3); return W;
  }
  private hand(s: "L" | "R", x: V3, z: V3) { const X = norm(x), y = norm(cross(z, X)), Z = cross(X, y), h = HAND[s]; qframe(h[0], h[1], h[2], X, y, Z, this.q, B[`hand${s}`]! * 4); }
  /** Bones from goals. */
  solve(g: Pose): this {
    const { q, p } = this, S = SLOT, v = (i: number): V3 => [g[i]!, g[i + 1]!, g[i + 2]!]; this.hip = v(S.p);
    qeul(g[S.pr]!, g[S.pr + 1]!, g[S.pr + 2]!, q, PEL * 4); qeul(g[S.c]!, g[S.c + 1]!, g[S.c + 2]!, T, 0); qmul(q, PEL * 4, T, 0, q, S2 * 4); qmix(q, PEL * 4, q, S2 * 4, 0.3, q, SP * 4); qmix(q, PEL * 4, q, S2 * 4, 0.66, q, S1 * 4);
    p.set(this.hip, PEL * 3); this.place(SP); this.place(S1); this.place(S2); this.place(NE);
    qeul(g[S.h]!, g[S.h + 1]!, g[S.h + 2]!, T, 0); qmul(q, S2 * 4, T, 0, q, HE * 4);
    if (g[S.lookw]! > 0.01) { const e = add(this.joint(NE), qrot(q, S2 * 4, [0, 0.17, 0.05])), d = sub(v(S.look), e), y = Math.atan2(d[0], d[2]), pt = -Math.atan2(d[1], Math.hypot(d[0], d[2])); /* not further round than a neck goes */ const f = qrot(q, S2 * 4, [0, 0, 1]), cy = Math.atan2(f[0], f[2]), dy = Math.atan2(Math.sin(y - cy), Math.cos(y - cy)); qeul(cy + Math.max(-1.25, Math.min(1.25, dy)), pt, g[S.h + 2]!, T, 0); qmix(q, HE * 4, T, 0, Math.min(1, g[S.lookw]!), q, HE * 4); }
    qmix(q, S2 * 4, q, HE * 4, 0.45, q, NE * 4); this.place(HE);
    const hold = Math.round(g[S.hold]!), top = v(S.g), dir = norm(v(S.d)); let face = v(S.f); face = norm(add(face, dir, -dot(face, dir)));
    for (const s of ["L", "R"] as const) {
      const l = s === "L", k = l ? 1 : -1, cl = B[`clav${s}`]!, a = ARM[s], on = hold === 1 || (hold === 2 && !l) || (hold === 3 && l), pole0 = v(l ? S.le : S.re), pole = qrot(q, S2 * 4, pole0); let to = v(l ? S.lh : S.rh), X: V3 | null = null, Z: V3 | null = null;
      /* the shoulder goes along with a raised or reaching arm */
      this.place(cl); const grip = on ? add(top, dir, l === (hold !== 2) && hold === 1 ? 0.056 : hold === 1 ? 0.158 : 0.09) : to, c = qrot(q, S2 * 4, [0, 1, 0]), fw = qrot(q, S2 * 4, [0, 0, 1]), sd = qrot(q, S2 * 4, [k, 0, 0]), r = sub(grip, this.joint(cl)), rl = Math.hypot(...r) || 1, up = dot(r, c) / rl, ff = dot(r, fw) / rl, across = -dot(r, sd) / rl, lift = Math.max(0, up + 0.15) * 0.50 + g[S.sh]! * 0.5, fwd = Math.max(-0.35, Math.min(0.5, ff * 0.22 + Math.max(0, across) * 0.35)) + g[S.sh + 1]! * 0.5;
      qeul(-k * fwd, 0, k * lift, T, 0); qmul(q, S2 * 4, T, 0, q, cl * 4); this.place(a.a);
      if (on) { /* wrist from the handle: the back of the hand turns so that the forearm runs into it as straight as it can */
        const y: V3 = l ? dir : [-dir[0], -dir[1], -dir[2]], sh = this.joint(a.a); let from = this.wrist[s] ?? add(sh, pole, 0.2);
        for (let i = 0; i < 3; i++) { let x = sub(grip, from); x = norm(add(x, dir, -dot(x, dir))); const z = cross(x, y); X = x; Z = z; to = [grip[0] - x[0] * GRIP[0] - z[0] * GRIP[1], grip[1] - x[1] * GRIP[0] - z[1] * GRIP[1], grip[2] - x[2] * GRIP[0] - z[2] * GRIP[1]]; this.reach(a, to, pole); from = this.joint(a.b); } this.wrist[s] = from;
        /* a handle just out of reach: the hand stays on it, the arm ends as near as it gets */
      } else { this.reach(a, to, pole); this.wrist[s] = null; }
      const H = a.c, F = a.b, w = on ? 1 : g[l ? S.lww : S.rww]!; q.copyWithin(H * 4, F * 4, F * 4 + 4); if (!on) { /* a hand at rest hangs a little inwards */ const cr = qrot(q, F * 4, HAND[s][1]); qaxis(norm(cr), (l ? -1 : 1) * 0.12, T, 0); qmul(T, 0, q, H * 4, q, H * 4); }
      if (w > 0.01) { if (!X) { X = v(l ? S.lw : S.rw); Z = v((l ? S.lw : S.rw) + 3); } T.set(q.subarray(H * 4, H * 4 + 4), 8); this.hand(s, X, Z!); if (w < 0.99) qmix(T, 8, q, H * 4, w, q, H * 4); }
      this.fingers(s, on ? 0.9 : g[l ? S.lg : S.rg]!); this.twist(s);
      /* leg */
      const G = LEG[s], ti = l ? S.lt : S.rt, yaw = g[ti]!, pit = g[ti + 1]!, ball = v(l ? S.lf : S.rf), ft = G.c, toe = B[`toe${s}`]!; qeul(yaw, pit, g[ti + 2]!, q, ft * 4); const back = qrot(q, ft * 4, sub(at(ft), at(toe))), ank: V3 = [ball[0] + back[0], ball[1] + BALL[1] + back[1], ball[2] + back[2]]; this.place(G.a);
      const ky = yaw + k * 0.10 + k * g[l ? S.lk : S.rk]!, hf = qrot(q, PEL * 4, [0, 0, 1]); this.reach(G, ank, norm([Math.sin(ky) + hf[0] * 0.35, 0.35, Math.cos(ky) + hf[2] * 0.35]));
      const low = Math.max(0, 1 - Math.max(0, ball[1]) / 0.05), bend = Math.max(0, Math.min(0.95, pit)) * low + Math.max(0, pit) * 0.12 * (1 - low); qeul(yaw, pit - bend, g[ti + 2]!, q, toe * 4);
    }
    this.face(g[S.jaw]!, g[S.smile]!); q.copyWithin(HAT * 4, HE * 4, HE * 4 + 4); if (hold || true) { /* bat: made hanging down, face to the front */ qframe([0, -1, 0], [0, 0, 1], [-1, 0, 0], dir, face, cross(dir, face), q, BAT * 4); }
    this.fk(); p.set(top, BAT * 3); this.batAt = top; return this;
  }
  batAt: V3 = [0, 1, 0];
  /** Curls the fingers round their own knuckles. */
  fingers(s: "L" | "R", c: number) { const q = this.q, h = B[`hand${s}`]!, k = s === "L" ? 1 : -1, ax = norm(qrot(q, h * 4, HAND[s][1])), f = B[`fing${s}`]!, g = B[`fing2${s}`]!, th = B[`thumb${s}`]!; qaxis(ax, -k * (c * 1.45 - 0.12), T, 0); qmul(T, 0, q, h * 4, q, f * 4); qaxis(ax, -k * (c * 3.0 - 0.2), T, 0); qmul(T, 0, q, h * 4, q, g * 4); const tx = norm(qrot(q, h * 4, HAND[s][0])); qaxis(tx, k * c * 0.75, T, 0); qmul(T, 0, q, h * 4, q, th * 4); }
  /** Forearm and upper arm share their turning along the arm, so skin and sleeves do not wring. */
  twist(s: "L" | "R") {
    const q = this.q, a = B[`arm${s}`]!, f = B[`fore${s}`]!, h = B[`hand${s}`]!, L = ARM[s], part = (from: number, to: number, axis: V3, k: number, out: number) => { /* turn of `to` against `from` along the limb */ T[0] = -q[from]!; T[1] = -q[from + 1]!; T[2] = -q[from + 2]!; T[3] = q[from + 3]!; qmul(T, 0, q, to, T, 4); const c = T[4]! * axis[0] + T[5]! * axis[1] + T[6]! * axis[2]; let an = 2 * Math.atan2(c, T[7]!); an = Math.atan2(Math.sin(an), Math.cos(an)); qaxis(axis, an * k, T, 0); qmul(q, from, T, 0, q, out); };
    part(f * 4, h * 4, L.d2, 0.62, B[`foreTw${s}`]! * 4); /* the sleeve end at the shoulder keeps half of the arm's own turning back */ const cl = B[`clav${s}`]! * 4, up = B[`upTw${s}`]! * 4; T[0] = -q[cl]!; T[1] = -q[cl + 1]!; T[2] = -q[cl + 2]!; T[3] = q[cl + 3]!; qmul(T, 0, q, a * 4, T, 4); const c = T[4]! * L.d1[0] + T[5]! * L.d1[1] + T[6]! * L.d1[2]; let an = 2 * Math.atan2(c, T[7]!); an = Math.atan2(Math.sin(an), Math.cos(an)); qaxis(L.d1, -an * 0.6, T, 0); qmul(q, a * 4, T, 0, q, up);
  }
  /** Mouth, eyelids and eyes, all measured against the head. */
  face(jaw: number, smile: number, blink = 0, ey = 0, ep = 0) { const q = this.q, h = HE * 4, turn = (b: number, y: number, p: number, r: number) => { qeul(y, p, r, T, 0); qmul(q, h, T, 0, q, b * 4); }; turn(JAW, 0, Math.max(0, jaw) * 0.38, 0); turn(B.lidL!, 0, blink * 0.55, 0); turn(B.lidR!, 0, blink * 0.55, 0); turn(B.eyeL!, ey, ep, 0); turn(B.eyeR!, ey, ep, 0); turn(B.lipL!, 0, jaw * 0.16, 0); turn(B.lipR!, 0, jaw * 0.16, 0); this.smile = smile; }
  smile = 0;
  /** This body becomes a mixture of two others. `only` limits it to some bones. */
  blend(a: Body, b: Body, k: number, only?: Uint8Array) { for (let i = 0; i < NB; i++) { const w = only ? k * only[i]! : k; qmix(a.q, i * 4, b.q, i * 4, w, this.q, i * 4); } const w = only ? k * only[PEL]! : k; for (let i = 0; i < 3; i++) { this.hip[i] = a.hip[i]! + (b.hip[i]! - a.hip[i]!) * w; this.batAt[i] = a.batAt[i]! + (b.batAt[i]! - a.batAt[i]!) * k; } this.smile = a.smile + (b.smile - a.smile) * w; this.fk(); this.p.set(this.batAt, BAT * 3); return this; }
  /** The same pose for a person who now stands elsewhere: nothing moves in the world. */
  rebase(x0: number, z0: number, yaw0: number, x1: number, z1: number, yaw1: number) { const d = yaw0 - yaw1, c = Math.cos(d), s = Math.sin(d), c1 = Math.cos(yaw1), s1 = Math.sin(yaw1), dx = x0 - x1, dz = z0 - z1, lx = dx * c1 - dz * s1, lz = dx * s1 + dz * c1, sy = Math.sin(d / 2), cy = Math.cos(d / 2), q = this.q; for (let i = 0; i < NB; i++) { const o = i * 4, X = q[o]!, Y = q[o + 1]!, Z = q[o + 2]!, W = q[o + 3]!; q[o] = cy * X + sy * Z; q[o + 1] = cy * Y + sy * W; q[o + 2] = cy * Z - sy * X; q[o + 3] = cy * W - sy * Y; } const t = (v: V3): V3 => [v[0] * c + v[2] * s + lx, v[1], v[2] * c - v[0] * s + lz]; this.hip = t(this.hip); this.batAt = t(this.batAt); this.fk(); this.p.set(this.batAt, BAT * 3); return this; }
  /** Turns head and neck (and a little of the eyes) to a point in the person's own space. */
  aim(to: V3, w: number, roll = 0) {
    if (w < 0.01) return this; const { q, p } = this, e = add(this.joint(HE), qrot(q, S2 * 4, [0, 0.08, 0.06])), d = sub(to, e), f = qrot(q, S2 * 4, [0, 0, 1]), cy = Math.atan2(f[0], f[2]), y = Math.atan2(d[0], d[2]), dy = Math.atan2(Math.sin(y - cy), Math.cos(y - cy)), pt = -Math.atan2(d[1], Math.hypot(d[0], d[2])), far = Math.max(0, Math.abs(dy) - 1.9); if (far > 0.6) w *= Math.max(0, 1 - (far - 0.6) * 2); qeul(cy + Math.max(-1.25, Math.min(1.25, dy)), Math.max(-1.0, Math.min(0.95, pt)), roll, T, 0); qmix(q, HE * 4, T, 0, w, q, HE * 4); qmix(q, S2 * 4, q, HE * 4, 0.45, q, NE * 4); void p; return this;
  }
  /** Bat held in one fist, as runners carry it: blade ahead of the hand, a little down. */
  carryBat(s: "L" | "R", low = 0.25) { const q = this.q, h = B[`hand${s}`]!, k = s === "L" ? 1 : -1, x = qrot(q, h * 4, HAND[s][0]), y = qrot(q, h * 4, HAND[s][1]), z = qrot(q, h * 4, HAND[s][2]), w = this.joint(h), d = norm([y[0] * k * 0.45 + x[0] * 0.75, y[1] * k * 0.45 + x[1] * 0.75 - low, y[2] * k * 0.45 + x[2] * 0.75]); let f = norm(add(z, d, -dot(z, d))); f = [f[0], f[1], f[2]]; const top: V3 = [w[0] + x[0] * GRIP[0] + z[0] * GRIP[1] - d[0] * 0.13, w[1] + x[1] * GRIP[0] + z[1] * GRIP[1] - d[1] * 0.13, w[2] + x[2] * GRIP[0] + z[2] * GRIP[1] - d[2] * 0.13]; qframe([0, -1, 0], [0, 0, 1], [-1, 0, 0], d, f, cross(d, f), q, BAT * 4); this.batAt = top; this.p.set(top, BAT * 3); this.fingers(s, 0.92); return this; }
  /** Hat back on the head after the head was turned. */
  wearHat() { this.q.copyWithin(HAT * 4, HE * 4, HE * 4 + 4); const r = qrot(this.q, HE * 4, OFF, HAT * 3); this.p[HAT * 3] = this.p[HE * 3]! + r[0]; this.p[HAT * 3 + 1] = this.p[HE * 3 + 1]! + r[1]; this.p[HAT * 3 + 2] = this.p[HE * 3 + 2]! + r[2]; }
  /** Hat or helmet in a hand instead of on the head. */
  holdHat(s: "L" | "R") { const w = this.joint(B[`hand${s}`]!), h = B[`hand${s}`]!, x = qrot(this.q, h * 4, HAND[s][0]); this.q.copyWithin(HAT * 4, S2 * 4, S2 * 4 + 4); const head = at(HAT), o = qrot(this.q, HAT * 4, [0, -0.02, 0.02]); void head; this.p.set([w[0] + x[0] * 0.14 + o[0], w[1] + x[1] * 0.14 - 0.12 + o[1], w[2] + x[2] * 0.14 + o[2]], HAT * 3); }
  /** Where a ball lies in the hand. */
  palm(s: "L" | "R"): V3 { const h = B[`hand${s}`]!, w = this.joint(h), x = qrot(this.q, h * 4, HAND[s][0]), z = qrot(this.q, h * 4, HAND[s][2]); return [w[0] + x[0] * 0.095 + z[0] * 0.048, w[1] + x[1] * 0.095 + z[1] * 0.048, w[2] + x[2] * 0.095 + z[2] * 0.048]; }
  copy(a: Body) { this.q.set(a.q); this.p.set(a.p); this.hip = [...a.hip]; this.batAt = [...a.batAt]; this.smile = a.smile; return this; }
  /** The same pose seen in a mirror: a left-hander from a right-hander. */
  mirror(a: Body) { for (let i = 0; i < NB; i++) { const j = MIRROR[i]!; this.q[i * 4] = a.q[j * 4]!; this.q[i * 4 + 1] = -a.q[j * 4 + 1]!; this.q[i * 4 + 2] = -a.q[j * 4 + 2]!; this.q[i * 4 + 3] = a.q[j * 4 + 3]!; } this.hip = [-a.hip[0], a.hip[1], a.hip[2]]; this.batAt = [-a.batAt[0], a.batAt[1], a.batAt[2]]; this.smile = a.smile; this.fk(); this.p.set(this.batAt, BAT * 3); return this; }
  /** Skinning rows (three per bone, twelve numbers) with the person standing at x, y, z, turned by yaw. */
  write(o: Float32Array, at0: number, x: number, y: number, z: number, yaw: number, size = 1) {
    const { q, p } = this, sy = Math.sin(yaw / 2), cy = Math.cos(yaw / 2), sn = Math.sin(yaw), cs = Math.cos(yaw);
    for (let i = 0; i < NB; i++) {
      const bx = q[i * 4]!, by = q[i * 4 + 1]!, bz = q[i * 4 + 2]!, bw = q[i * 4 + 3]!, X = cy * bx + sy * bz, Y = cy * by + sy * bw, Z = cy * bz - sy * bx, W = cy * bw - sy * by, rx = REST[i * 3]!, ry = REST[i * 3 + 1]!, rz = REST[i * 3 + 2]!;
      const xx = X * X, yy = Y * Y, zz = Z * Z, xy = X * Y, xz = X * Z, yz = Y * Z, wx = W * X, wy = W * Y, wz = W * Z, m0 = (1 - 2 * (yy + zz)) * size, m1 = 2 * (xy - wz) * size, m2 = 2 * (xz + wy) * size, m3 = 2 * (xy + wz) * size, m4 = (1 - 2 * (xx + zz)) * size, m5 = 2 * (yz - wx) * size, m6 = 2 * (xz - wy) * size, m7 = 2 * (yz + wx) * size, m8 = (1 - 2 * (xx + yy)) * size;
      let px = p[i * 3]!, py = p[i * 3 + 1]!, pz = p[i * 3 + 2]!; if (this.smile && (i === B.lipL || i === B.lipR)) { const k = i === B.lipL ? 1 : -1, r = qrot(q, HE * 4, [k * this.smile * 0.005, this.smile * 0.006, -Math.abs(this.smile) * 0.003]); px += r[0]; py += r[1]; pz += r[2]; }
      const wx0 = x + size * (px * cs + pz * sn), wy0 = y + size * py, wz0 = z + size * (pz * cs - px * sn), k = at0 + i * 12; o[k] = m0; o[k + 1] = m1; o[k + 2] = m2; o[k + 3] = wx0 - (m0 * rx + m1 * ry + m2 * rz); o[k + 4] = m3; o[k + 5] = m4; o[k + 6] = m5; o[k + 7] = wy0 - (m3 * rx + m4 * ry + m5 * rz); o[k + 8] = m6; o[k + 9] = m7; o[k + 10] = m8; o[k + 11] = wz0 - (m6 * rx + m7 * ry + m8 * rz);
    }
  }
}
const MIRROR = BONES.map((b) => B[b.endsWith("L") ? b.slice(0, -1) + "R" : b.endsWith("R") ? b.slice(0, -1) + "L" : b]!);
/** Bones above the waist, for a second movement on top of running legs. */
export const UPPER = new Uint8Array(NB).map((_, i) => { const n = BONES[i]!; return /thigh|calf|foot|toe|pelvis|^spine$/.test(n) ? 0 : 1; });

/* ------------------------------------------------ recordings ------------------------------------------------ */
/** Bones a recording speaks about, in its order. */
export const TAKEN = ["pelvis", "spine", "spine1", "spine2", "neck", "head", "clavL", "armL", "foreL", "handL", "fingL", "fing2L", "thumbL", "clavR", "armR", "foreR", "handR", "fingR", "fing2R", "thumbR", "thighL", "calfL", "footL", "toeL", "thighR", "calfR", "footR", "toeR"].map((b) => B[b]!);
export class Clip {
  constructor(public q: Int16Array | Float32Array, public hip: Float32Array, public n: number, public dur: number, public loop: boolean, /** Metres a second on the ground. */ public speed = 0) {}
  /** Puts a body into the recording at second t. The hips keep their height and sway; the way covered is left to the game. */
  at(t: number, b: Body): Body {
    const k = this.loop ? ((((t / this.dur) % 1) + 1) % 1) * this.n : Math.max(0, Math.min(0.99999, t / this.dur)) * (this.n - 1), i = Math.floor(k), j = this.loop ? (i + 1) % this.n : Math.min(this.n - 1, i + 1), u = k - i, m = TAKEN.length;
    for (let e = 0; e < m; e++) qmix(this.q, (i * m + e) * 4, this.q, (j * m + e) * 4, u, b.q, TAKEN[e]! * 4); for (let e = 0; e < 3; e++) b.hip[e] = this.hip[i * 3 + e]! + (this.hip[j * 3 + e]! - this.hip[i * 3 + e]!) * u;
    b.face(0, 0); b.twist("L"); b.twist("R"); b.q.copyWithin(HAT * 4, HE * 4, HE * 4 + 4); b.fk(); return b;
  }
}

/** Opens a packed file of recordings: a JSON head, then every number's way through time, each frame as the difference to the one before. */
export function unpackClips(b: ArrayBuffer): Record<string, Clip> {
  const len = new DataView(b).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, len))) as Record<string, [number, number, number, number, number]>, d = new Int16Array(b, 4 + len), cols = TAKEN.length * 3 + 3, total = d.length / cols, out: Record<string, Clip> = {};
  for (const k in head) {
    const [at, n, dur, loop, speed] = head[k]!, q = new Int16Array(n * TAKEN.length * 4), hip = new Float32Array(n * 3);
    for (let c = 0; c < cols; c++) { let v = 0; for (let f = 0; f < n; f++) { v += d[c * total + at + f]!; if (c < cols - 3) q[(f * TAKEN.length + Math.floor(c / 3)) * 4 + (c % 3)] = v; else hip[f * 3 + c - cols + 3] = v / 8000; } }
    for (let i = 0; i < n * TAKEN.length; i++) { const x = q[i * 4]! / 16383, y = q[i * 4 + 1]! / 16383, z = q[i * 4 + 2]! / 16383; q[i * 4 + 3] = Math.round(Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z)) * 16383); }
    out[k] = new Clip(q, hip, n, dur, !!loop, speed);
  }
  return out;
}
