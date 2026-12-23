import { THREE, Rig, clamp, lerp, mixPose, pose, stand, stride, play, type Keys, type Pose } from "@engine";
/* How cricketers move. The batter is right-handed and stands side-on: his root has no rotation, so +x is the off side and -z the way to the bowler. */
type V3 = [number, number, number];
const T90 = Math.PI / 2;
/** A moment of batting: the body, and the bat by the top of its handle, the way the blade points and the way its face looks. */
export interface Moment { b: Pose; g: V3; d: V3; f: V3 }
const mo = (b: Partial<Pose>, g: V3, d: V3, f: V3, base: Pose = STANCE): Moment => ({ b: pose(b, base), g, d, f });
const mixV = (a: V3, b: V3, k: number): V3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
export const mix = (a: Moment, b: Moment, k: number): Moment => ({ b: mixPose(a.b, b.b, k), g: mixV(a.g, b.g, k), d: mixV(a.d, b.d, k), f: mixV(a.f, b.f, k) });
/** Metres from the top of the handle to the middle of the bat. */
export const SWEET = 0.64;

const STANCE: Pose = pose({ p: [-0.1, 0.8, 0], pr: [T90 + 0.1, 0.26, 0], c: [0.12, 0.34, 0], h: [1.12, -0.34, -0.3], lf: [0.02, 0.09, -0.27], rf: [0, 0.09, 0.23], lt: [T90 + 0.3, 0, 0], rt: [T90 - 0.05, 0, 0], le: [0.7, -0.3, -0.7], re: [-0.8, -0.35, -0.5] });
const stance: Moment = mo({}, [0.3, 0.83, -0.05], [0.06, -0.96, 0.24], [0.25, 0, -1]);
const lift: Moment = mo({ p: [-0.12, 0.83, 0.06], pr: [T90 - 0.06, 0.2, 0], c: [-0.12, 0.26, 0], h: [1.42, -0.26, -0.26], lf: [0.05, 0.1, -0.33], lt: [T90 + 0.35, 0.1, 0] }, [0.16, 1.1, 0.16], [0.16, 0.62, 0.78], [0.6, 0.5, -0.6]);
/** Waiting for the ball: the bat taps the ground, the knees give. */
export const waiting = (t: number): Moment => { const m = mix(stance, stance, 0), tap = Math.max(0, Math.sin(t * 5.2)) * (Math.sin(t * 0.9) > -0.2 ? 1 : 0), s = Math.sin(t * 1.7) * 0.012; m.b.p[1] += s; m.g[1] += tap * 0.055 + s; m.d[2] += tap * 0.1; return m; };
/** The bat goes up while the bowler lets go. */
export const lifted = (t: number, k: number): Moment => mix(waiting(t), lift, k * k * (3 - 2 * k));

/** A stroke to a ball at `ball` (batter's space), towards -1 leg, 0 straight, 1 off. Contact is at second 0. */
export function stroke(dir: number, ball: V3, from: Moment, down: number): [number, Moment, ("hold" | "snap" | undefined)?][] {
  const high = ball[1] > 0.92, low = ball[1] < 0.3, hit = (d: V3, b: Partial<Pose>, f: V3): Moment => { const l = Math.hypot(...d), u: V3 = [d[0] / l, d[1] / l, d[2] / l]; return mo(b, [ball[0] - u[0] * SWEET, ball[1] - u[1] * SWEET, ball[2] - u[2] * SWEET + 0.05], u, f); }, dip = low ? 0.12 : 0;
  if (dir < 0) { // round to the leg side: hips open, the bat swings across and over the shoulder
    const body: Partial<Pose> = { p: [-0.12, 0.88 - dip, -0.08], pr: [T90 + 0.72, 0.1, 0.05], c: [0.5, 0.2, 0.05], h: [0.72, -0.1, -0.12], lf: [-0.2, 0.09, -0.42], lt: [T90 + 1, 0, 0], rf: [0.04, 0.12, 0.26], rt: [T90 + 0.6, 0.35, 0] };
    return [[-down, from], [0, hit(high ? [0.93, -0.1, -0.24] : [0.62, low ? -0.8 : -0.66, -0.26], body, [-0.35, 0.2, -1]), "snap"], [0.085, mo({ ...body, c: [0.95, 0.12, 0.05], h: [0.3, -0.16, 0] }, [-0.16, high ? 1.36 : 1.14, -0.55], [-0.42, high ? 0.2 : 0.02, -0.9], [-0.9, 0.35, 0.3])], [0.2, mo({ ...body, pr: [T90 + 1, 0.04, 0.06], c: [1.15, -0.04, 0.05], h: [-0.1, -0.3, 0], rf: [0, 0.2, 0.2], rt: [T90 + 1, 0.8, 0] }, [-0.52, 1.5, -0.2], [-0.62, 0.42, 0.6], [-0.3, 0.6, 0.6])], [0.42, mo({ ...body, p: [-0.14, 0.9, -0.12], pr: [T90 + 1.05, 0.02, 0.05], c: [1.1, -0.1, 0.04], h: [-0.12, -0.36, 0], rf: [0, 0.2, 0.2], rt: [T90 + 1, 0.8, 0] }, [-0.42, 1.58, 0.12], [0.3, 0.1, 0.95], [0.1, 0.9, 0.2]), "hold"]];
  }
  if (high) { // short ball: up on the toes, flat bat
    const cut = dir > 0, body: Partial<Pose> = { p: [-0.14, 0.93, 0.06], pr: [T90 + (cut ? -0.1 : 0.45), 0.08, 0], c: [cut ? 0.05 : 0.45, 0.06, 0], h: [cut ? 1.3 : 0.9, -0.12, -0.12], lf: [-0.04, 0.1, -0.24], rf: [0.06, 0.13, 0.3], rt: [T90, 0.35, 0] };
    return [[-down, from], [0, hit(cut ? [0.95, -0.08, -0.12] : [0.7, 0.42, -0.3], body, cut ? [0.3, 0.1, -1] : [0, 0.6, -1]), "snap"], [0.09, mo({ ...body, c: [cut ? 0.4 : 0.8, 0.02, 0] }, cut ? [0.42, 1.38, -0.42] : [0.04, 1.62, -0.46], cut ? [0.72, 0.1, -0.7] : [-0.1, 0.66, -0.74], [-0.5, 0.6, -0.6])], [0.38, mo({ ...body, pr: [T90 + 0.5, 0.02, 0], c: [cut ? 0.62 : 1, -0.06, 0], h: [0.5, -0.2, 0], rf: [0.02, 0.17, 0.24], rt: [T90 + 0.5, 0.6, 0] }, [-0.1, 1.66, -0.22], [-0.66, 0.42, 0.5], [-0.3, 0.7, 0.5]), "hold"]];
  }
  /* front foot to the pitch of the ball, high elbow, full face */
  const off = dir > 0, foot: V3 = [off ? 0.3 : 0.16, 0.09, off ? -0.6 : -0.7], body: Partial<Pose> = { p: [off ? 0.07 : 0.02, 0.76 - dip, -0.33], pr: [T90 + 0.24, 0.34, 0], c: [0.24, 0.32, -0.05], h: [0.86, -0.36, -0.2], lf: foot, lt: [off ? T90 + 0.45 : T90 + 0.95, 0, 0], rf: [0, 0.13, 0.22], rt: [T90 + 0.15, 0.42, 0], le: [0.95, 0.35, 0.1] };
  return [[-down, from], [0, hit(off ? [0.2, -0.95, -0.02] : [0.02, -0.98, -0.02], body, off ? [0.65, 0.15, -0.8] : [0, 0.22, -1]), "snap"], [0.09, mo({ ...body, p: [body.p![0], 0.8 - dip, -0.36], c: [0.4, 0.14, 0] }, off ? [0.5, 1.2, -0.78] : [0.18, 1.24, -0.92], off ? [0.55, -0.3, -0.78] : [0.02, -0.24, -0.97], off ? [0.5, 0.8, 0.2] : [0, 1, -0.3])], [0.2, mo({ ...body, p: [body.p![0], 0.86, -0.36], pr: [T90 + 0.5, 0.16, 0], c: [0.5, -0.02, 0], h: [0.55, -0.24, -0.1], rf: [0, 0.17, 0.16], rt: [T90 + 0.4, 0.62, 0] }, off ? [0.4, 1.56, -0.66] : [0.1, 1.6, -0.72], off ? [0.4, 0.74, -0.5] : [-0.04, 0.8, -0.55], [0.1, 0.6, 0.8])], [0.46, mo({ ...body, p: [body.p![0], 0.89, -0.34], pr: [T90 + 0.62, 0.1, 0], c: [0.62, -0.1, 0], h: [0.4, -0.3, 0], rf: [0, 0.17, 0.12], rt: [T90 + 0.5, 0.66, 0] }, off ? [0.16, 1.66, -0.4] : [-0.06, 1.64, -0.42], off ? [-0.12, 0.42, 0.9] : [-0.4, 0.34, 0.85], [0, 0.9, 0.3]), "hold"]];
}
export const during = (keys: ReturnType<typeof stroke>, t: number): Moment => { let i = 0; while (i < keys.length - 1 && t >= keys[i + 1]![0]) i++; const a = keys[i]!, b = keys[i + 1]; if (!b || t <= a[0]) return mix(a[1], a[1], 0); const k = clamp((t - a[0]) / (b[0] - a[0])); return mix(a[1], b[1], b[2] === "snap" ? Math.pow(k, 1.7) : b[2] === "hold" ? 1 - (1 - k) * (1 - k) : k); };
/** Bat in the air, facing the crowd. */
export const cheerBat = (t: number): Moment => { const s = Math.sin(t * 3.4); return { b: pose({ p: [0, 0.93 + Math.abs(s) * 0.02, 0], pr: [Math.PI - 0.5, 0, 0], c: [0.1 * s, -0.06, 0], h: [0.2, -0.18, 0], lh: [-0.36, 1.12, -0.2], rh: [0.16, 2, -0.12], lf: [-0.12, 0.09, -0.02], rf: [0.13, 0.09, 0.06], lt: [Math.PI - 0.3, 0, 0], rt: [Math.PI - 0.8, 0, 0], re: [-0.8, 0, -0.4], le: [0.9, 0, -0.5] }), g: [0.18, 2 + s * 0.05, -0.14], d: [0.16 + s * 0.1, 0.97, -0.05], f: [0, 0, -1] }; };
export const sadBat = (t: number): Moment => { const s = Math.sin(t * 1.4) * 0.01; return { b: pose({ p: [-0.1, 0.92 + s, 0], pr: [Math.PI - 0.3, 0.04, 0], c: [0, 0.16, 0], h: [0.1, 0.46, 0], lf: [-0.22, 0.09, 0.02], rf: [0.03, 0.09, 0.06], lt: [Math.PI, 0, 0], rt: [Math.PI - 0.5, 0, 0] }), g: [0.2, 0.86, 0], d: [0.26, -0.95, 0.12], f: [0, 0, -1] }; };

const F = new THREE.Vector3(), W = new THREE.Vector3();
/** Puts both hands on the handle: solves once, then moves the wrists back from the grip along the forearms. */
export function grip(rig: Rig, m: Moment, both = true): Pose {
  const l = Math.hypot(...m.d) || 1, u: V3 = [m.d[0] / l, m.d[1] / l, m.d[2] / l], b = m.b, on = (q: number): V3 => [m.g[0] + u[0] * q, m.g[1] + u[1] * q, m.g[2] + u[2] * q], top = on(both ? 0.055 : 0.1), low = on(0.175); if (both) b.lh = top; b.rh = both ? low : top; rig.solve(b);
  for (const [i, k, to] of [[5, "lh", top], [8, "rh", both ? low : top]] as const) { if (!both && k === "lh") continue; F.set(0, 1, 0).applyQuaternion(rig.rot[i]!); b[k] = [to[0] - F.x * 0.072, to[1] - F.y * 0.072, to[2] - F.z * 0.072]; } return b;
}
const BX = new THREE.Vector3(), BY = new THREE.Vector3(), BZ = new THREE.Vector3(), BM = new THREE.Matrix4();
/** Bat model: handle top at the origin, blade along -y, face +z. */
export function setBat(o: THREE.Object3D, m: Moment) { BY.set(...m.d).negate().normalize(); BZ.set(...m.f); BX.crossVectors(BY, BZ).normalize(); BZ.crossVectors(BX, BY); o.position.set(...m.g); o.quaternion.setFromRotationMatrix(BM.makeBasis(BX, BY, BZ)); }

/* ---------------------------------------- bowling: right arm, quick; the ball leaves at second 0 ---------------------------------------- */
export const RELEASE: V3 = [-0.13, 2.02, 0.2];
const GATHER: Pose = pose({ p: [0, 1.08, -0.1], pr: [-0.7, -0.08, 0.04], c: [-0.5, -0.14, 0.05], h: [0.95, 0.04, 0], lh: [0.14, 1.86, 0.32], rh: [-0.1, 1.42, 0.24], lf: [0.05, 0.62, 0.2], rf: [-0.08, 0.3, -0.18], lt: [-0.3, 0.5, 0], rt: [-0.9, 0.5, 0], le: [0.7, 0, -0.5], re: [-0.8, -0.5, -0.2] });
const DELIVERY: Keys = [
  [-0.46, stride(0.62, 7.5)], [-0.3, GATHER],
  [-0.17, pose({ p: [0, 0.9, -0.04], pr: [-1, -0.12, 0.04], c: [-0.5, -0.2, 0.08], h: [1.25, 0.1, 0], lh: [0.12, 1.92, 0.4], rh: [-0.3, 0.98, -0.24], lf: [0.06, 0.52, 0.52], rf: [-0.05, 0.09, -0.26], lt: [-0.2, -0.2, 0], rt: [-1.3, 0, 0], re: [-0.7, 0.2, -0.7] }), "hold"],
  [-0.085, pose({ p: [0.01, 0.88, 0.12], pr: [-0.72, -0.06, 0.05], c: [-0.42, -0.12, 0.14], h: [0.95, 0.12, 0], lh: [0.26, 1.5, 0.62], rh: [-0.42, 1.48, -0.42], lf: [0.07, 0.09, 0.66], rf: [-0.04, 0.12, -0.24], lt: [-0.05, -0.05, 0], rt: [-1, 0.45, 0], re: [-0.7, 0.6, -0.5] })],
  [0, pose({ p: [0.03, 0.9, 0.34], pr: [0, 0.06, 0.1], c: [0.06, 0.06, 0.2], h: [0, 0.06, -0.14], lh: [0.34, 1.02, 0.42], rh: RELEASE, lf: [0.07, 0.09, 0.66], rf: [-0.06, 0.18, -0.08], lt: [0, 0, 0], rt: [-0.5, 0.85, 0], re: [-0.6, 0.9, 0.1] })],
  [0.09, pose({ p: [0.03, 0.87, 0.46], pr: [0.36, 0.26, 0.06], c: [0.36, 0.42, 0.08], h: [-0.4, -0.3, 0], lh: [0.42, 0.96, 0.1], rh: [0, 1.24, 1.06], lf: [0.07, 0.09, 0.66], rf: [-0.08, 0.34, 0.1], lt: [0, 0.1, 0], rt: [-0.2, 1, 0], re: [-0.5, 0.9, 0.3] })],
  [0.2, pose({ p: [0.05, 0.82, 0.62], pr: [0.6, 0.42, 0.02], c: [0.5, 0.62, 0], h: [-0.8, -0.62, 0], lh: [0.46, 1.06, 0.16], rh: [0.42, 0.62, 0.86], lf: [0.07, 0.12, 0.66], rf: [-0.02, 0.44, 0.62], lt: [0, 0.4, 0], rt: [0, 0.7, 0], re: [-0.5, 0.6, 0.4] })],
  [0.36, pose({ p: [0.02, 0.84, 0.94], pr: [0.4, 0.3, 0], c: [0.34, 0.4, 0], h: [-0.55, -0.5, 0], lh: [0.42, 1.06, 0.7], rh: [0.3, 0.78, 1.02], lf: [0.09, 0.3, 0.7], rf: [-0.06, 0.09, 1.16], lt: [0, 0.9, 0], rt: [0.1, 0, 0] })],
];
/** Where the bowler is in his run-up and delivery, by seconds to the release: body, and metres behind the crease line. */
export function bowling(t: number, dist: number, time: number, out: Pose): { p: Pose; z: number } {
  if (t < DELIVERY[0]![0]) { const k = clamp((t + time) / (time - 0.46)), v = lerp(3.4, 7.6, Math.min(1, k * 1.5)), z = -dist * (1 - Math.pow(k, 1.25)) - 1.1; stride((((z + 40) / 3.05) % 1 + 1.62 + (1.1 / 3.05) * 0) % 1, v, out); return { p: out, z }; }
  if (t < 0.36) { play(DELIVERY, t, out); return { p: out, z: t < 0 ? -1.1 * Math.pow(clamp(-t / 0.46), 1.1) : 0 }; }
  const u = t - 0.36, z = 0.98 + 2.2 * (1 - Math.exp(-u * 1.7)), v = 2.2 * 1.7 * Math.exp(-u * 1.7), a = stride((0.25 + z / 1.7) % 1, clamp(v, 1.4, 5)), w = watching(t), k = clamp(u / 1.1), c = clamp(u / 0.18); mixPose(a, w, k * k, out); if (c < 1) { const e = DELIVERY[DELIVERY.length - 1]![1], q = pose({ p: [e.p[0], e.p[1], e.p[2] - 0.98], lf: [e.lf[0], e.lf[1], e.lf[2] - 0.98], rf: [e.rf[0], e.rf[1], e.rf[2] - 0.98], lh: [e.lh[0], e.lh[1], e.lh[2] - 0.98], rh: [e.rh[0], e.rh[1], e.rh[2] - 0.98] }, e); mixPose(q, mixPose(out, out, 0), c, out); } return { p: out, z };
}
export const watching = (t: number): Pose => { const s = Math.sin(t * 1.9) * 0.008; return pose({ p: [0.02, 0.91 + s, 0], pr: [0.1, 0.03, 0], c: [0.05, 0.03, 0], h: [-0.1, -0.04, 0], lh: [0.24, 1.0 + s, 0.02], rh: [-0.24, 1.0 + s, 0.02], le: [0.9, 0.1, -0.5], re: [-0.9, 0.1, -0.5], lf: [0.14, 0.09, 0.03], rf: [-0.14, 0.09, -0.03], lt: [0.25, 0, 0], rt: [-0.25, 0, 0] }); };
/** At the top of the run-up: ball tossed from hand to hand. */
export const atMark = (t: number): Pose => { const s = Math.sin(t * 2.6); return pose({ p: [0, 0.92, 0], c: [0, 0.05, 0], h: [0, -0.02, 0], lh: [0.12, 1.14 + s * 0.03, 0.3], rh: [-0.12, 1.14 - s * 0.03, 0.3], lf: [0.1, 0.09, 0.08], rf: [-0.1, 0.09, -0.06] }); };

/* ---------------------------------------- the field ---------------------------------------- */
const crouch = pose({ p: [0, 0.68, -0.08], pr: [0, 0.42, 0], c: [0, 0.22, 0], h: [0, -0.56, 0], lh: [0.17, 0.52, 0.34], rh: [-0.17, 0.52, 0.34], lf: [0.25, 0.09, 0.02], rf: [-0.25, 0.09, 0], lt: [0.3, 0, 0], rt: [-0.3, 0, 0], le: [0.8, 0.1, -0.4], re: [-0.8, 0.1, -0.4] });
const lift2 = (p: Pose, y: number, z = 0): Pose => pose({ p: [p.p[0], p.p[1] + y, p.p[2] + z], lh: [p.lh[0], p.lh[1] + y, p.lh[2] + z], rh: [p.rh[0], p.rh[1] + y, p.rh[2] + z], lf: [p.lf[0], p.lf[1] + y, p.lf[2] + z], rf: [p.rf[0], p.rf[1] + y, p.rf[2] + z] }, p);
const JOY = pose({ p: [0, 0.95, 0], c: [0, -0.12, 0], h: [0, -0.3, 0], lh: [0.3, 1.96, 0.04], rh: [-0.3, 1.96, 0.04], le: [0.8, 0, -0.4], re: [-0.8, 0, -0.4], lf: [0.12, 0.09, 0], rf: [-0.12, 0.09, 0] }), SAD = pose({ p: [0, 0.92, 0], c: [0, 0.05, 0], h: [0, 0.3, 0], lh: [0.13, 1.68, 0.02], rh: [-0.13, 1.68, 0.02], le: [1, 0.3, 0.1], re: [-1, 0.3, 0.1] });
export const FIELD: Record<string, { dur: number; frames: number; loop?: boolean; pose: (t: number) => Pose }> = {
  ready: { dur: 2.4, frames: 16, loop: true, pose: (t) => { const s = Math.sin((t / 2.4) * Math.PI * 2), c = Math.cos((t / 2.4) * Math.PI * 2); return pose({ p: [s * 0.045, crouch.p[1] + Math.abs(c) * 0.02, crouch.p[2]], pr: [s * 0.05, crouch.pr[1], 0] }, crouch); } },
  run: { dur: 0.46, frames: 18, loop: true, pose: (t) => stride(t / 0.46, 7) },
  back: { dur: 0.9, frames: 18, loop: true, pose: (t) => stride(t / 0.9, 2.2) },
  catch: { dur: 0.7, frames: 14, pose: (t) => play([[0, crouch], [0.16, pose({ p: [0, 0.9, 0], c: [0, -0.1, 0], h: [0, -0.44, 0], lh: [0.09, 1.62, 0.34], rh: [-0.09, 1.62, 0.34], lf: [0.17, 0.09, 0.08], rf: [-0.15, 0.09, -0.08] })], [0.3, pose({ p: [0, 0.84, -0.04], pr: [0, 0.1, 0], c: [0, 0.16, 0], h: [0, 0.12, 0], lh: [0.08, 1.12, 0.26], rh: [-0.08, 1.12, 0.26], lf: [0.17, 0.09, 0.08], rf: [-0.15, 0.09, -0.08] }), "hold"], [0.7, JOY]], t) },
  stoop: { dur: 0.7, frames: 14, pose: (t) => play([[0, stride(0.2, 5)], [0.18, pose({ p: [0, 0.5, -0.06], pr: [0, 0.75, 0], c: [0, 0.4, 0], h: [0, -0.7, 0], lh: [0.1, 0.16, 0.36], rh: [-0.1, 0.16, 0.36], lf: [0.14, 0.09, 0.24], rf: [-0.16, 0.12, -0.3], rt: [-0.2, 0.5, 0] })], [0.42, pose({ p: [0, 0.88, -0.02], pr: [-0.7, -0.05, 0], c: [-0.4, -0.05, 0], h: [0.8, 0, 0], lh: [0.42, 1.5, 0.36], rh: [-0.5, 1.5, -0.3], lf: [0.1, 0.24, 0.3], rf: [-0.14, 0.09, -0.16], re: [-0.8, 0.4, -0.2] })], [0.54, pose({ p: [0, 0.88, 0.14], pr: [0.2, 0.2, 0], c: [0.3, 0.2, 0], lh: [0.36, 1.06, 0], rh: [-0.06, 1.62, 0.5], lf: [0.1, 0.09, 0.42], rf: [-0.12, 0.14, -0.16], rt: [-0.2, 0.5, 0] }), "snap"], [0.7, watching(0)]], t) },
  dive: { dur: 0.95, frames: 18, pose: (t) => play([[0, stride(0.1, 7)], [0.2, pose({ p: [0, 0.62, 0.3], pr: [0, 1.15, 0], c: [0, 0.1, 0], h: [0, -0.8, 0], lh: [0.12, 0.72, 1.16], rh: [-0.12, 0.72, 1.16], lf: [0.12, 0.42, -0.42], rf: [-0.12, 0.3, -0.46], lt: [0, 1.2, 0], rt: [0, 1.2, 0] })], [0.36, pose({ p: [0, 0.2, 0.72], pr: [0, 1.5, 0], c: [0, -0.12, 0], h: [0, -0.7, 0], lh: [0.12, 0.14, 1.72], rh: [-0.12, 0.14, 1.72], lf: [0.13, 0.24, -0.1], rf: [-0.13, 0.2, -0.12], lt: [0, 1.5, 0], rt: [0, 1.5, 0] })], [0.7, pose({ p: [0, 0.17, 0.9], pr: [0, 1.5, 0], c: [0, -0.16, 0], h: [0, -0.7, 0], lh: [0.12, 0.12, 1.86], rh: [-0.12, 0.12, 1.86], lf: [0.13, 0.16, 0.06], rf: [-0.13, 0.14, 0.04], lt: [0, 1.5, 0], rt: [0, 1.5, 0] }), "hold"], [0.95, pose({ p: [0, 0.42, 0.8], pr: [0, 0.8, 0], c: [0, 0, 0], h: [0, -0.7, 0], lh: [0.2, 0.2, 1.2], rh: [-0.2, 0.5, 1.2], lf: [0.13, 0.12, 0.5], rf: [-0.13, 0.1, 0.24], lt: [0, 0.9, 0], rt: [0, 1.2, 0] })]], t) },
  joy: { dur: 0.72, frames: 16, loop: true, pose: (t) => { const k = (t / 0.72) * Math.PI * 2, y = Math.max(0, Math.sin(k)) * 0.24; return lift2(pose({ p: [0, 0.93 - Math.max(0, -Math.sin(k)) * 0.12, 0], lh: [0.3, 1.92 + Math.sin(k) * 0.08, 0.06], rh: [-0.26, 1.98 - Math.sin(k) * 0.08, 0.06] }, JOY), y); } },
  sad: { dur: 3, frames: 12, loop: true, pose: (t) => pose({ h: [Math.sin((t / 3) * Math.PI * 2) * 0.2, 0.26, 0] }, SAD) },
};
/* ---------------------------------------- the stands ---------------------------------------- */
const SIT = pose({ p: [0, 0.5, -0.06], pr: [0, -0.06, 0], c: [0, 0.14, 0], h: [0, -0.02, 0], lh: [0.12, 0.62, 0.26], rh: [-0.12, 0.62, 0.26], lf: [0.11, 0.09, 0.36], rf: [-0.11, 0.09, 0.36] });
export const STANDS: Record<string, { dur: number; frames: number; loop?: boolean; pose: (t: number) => Pose }> = {
  sit: { dur: 4, frames: 14, loop: true, pose: (t) => { const s = Math.sin((t / 4) * Math.PI * 2), c = Math.cos((t / 4) * Math.PI * 4); return pose({ pr: [0, -0.06 + c * 0.02, 0], h: [s * 0.36, -0.04 + c * 0.05, 0] }, SIT); } },
  clap: { dur: 0.42, frames: 10, loop: true, pose: (t) => { const k = 0.5 + 0.5 * Math.cos((t / 0.42) * Math.PI * 2), w = 0.02 + k * 0.17; return pose({ lh: [w, 1.12, 0.3], rh: [-w, 1.12, 0.3], le: [1, -0.2, -0.2], re: [-1, -0.2, -0.2], h: [0, -0.1, 0] }, SIT); } },
  cheer: { dur: 0.62, frames: 14, loop: true, pose: FIELD.joy!.pose && ((t) => { const k = (t / 0.62) * Math.PI * 2, y = Math.max(0, Math.sin(k)) * 0.16; return lift2(pose({ p: [0, 0.93 - Math.max(0, -Math.sin(k)) * 0.08, 0], lh: [0.3 + Math.sin(k) * 0.05, 1.92, 0.08], rh: [-0.3 - Math.sin(k) * 0.05, 1.92, 0.08] }, JOY), y); }) },
  wave: { dur: 1.6, frames: 16, loop: true, pose: (t) => { const s = Math.sin((t / 1.6) * Math.PI * 2); return pose({ p: [s * 0.05, 0.93, 0], c: [0, 0, s * 0.16], lh: [0.3 + s * 0.24, 1.9 - Math.abs(s) * 0.06, 0.05], rh: [-0.3 + s * 0.24, 1.9 - Math.abs(s) * 0.06, 0.05] }, JOY); } },
};
/* ---------------------------------------- the umpire ---------------------------------------- */
const UMP = pose({ p: [0, 0.9, 0], pr: [0, 0.1, 0], c: [0, 0.12, 0], h: [0, -0.1, 0], lh: [0.14, 0.96, -0.2], rh: [-0.14, 0.96, -0.2], le: [0.9, 0, -0.3], re: [-0.9, 0, -0.3], lf: [0.14, 0.09, 0], rf: [-0.14, 0.09, 0], lt: [0.2, 0, 0], rt: [-0.2, 0, 0] });
/** Six: both arms up. Four: a hand swept across. Out: one finger. */
export const umpire = (sign: string, t: number): Pose => { const k = clamp(t / 0.35), e = k * k * (3 - 2 * k); if (sign === "6") return mixPose(UMP, pose({ p: [0, 0.93, 0], c: [0, -0.05, 0], h: [0, -0.1, 0], lh: [0.24, 1.98, 0], rh: [-0.24, 1.98, 0], le: [0.8, 0, -0.4], re: [-0.8, 0, -0.4] }, UMP), e); if (sign === "4") { const s = Math.sin(t * 6.5); return mixPose(UMP, pose({ p: [0, 0.93, 0], rh: [-0.12 - s * 0.3, 1.24, 0.5 - Math.abs(s) * 0.1], re: [-0.8, -0.4, 0.2], lh: [0.16, 0.9, -0.12] }, UMP), e); } if (sign === "W") return mixPose(UMP, pose({ p: [0, 0.94, 0], h: [0, 0, 0], rh: [-0.24, 1.98, 0.1], re: [-0.8, 0.2, -0.3], lh: [0.24, 0.9, -0.02] }, UMP), e); return UMP; };
export { stand };
/** The other batter, waiting at the bowler's end with his bat on the ground. */
export const partner = (t: number, go = 0): Moment => { const s = Math.sin(t * 1.3) * 0.008; return { b: pose({ p: [0.02, 0.9 + s, 0.02 + go * 0.1], pr: [-0.25, 0.1 + go * 0.12, 0], c: [-0.1, 0.12, 0], h: [0.3, -0.12, 0], lh: [0.25, 1.02, 0.08], le: [0.9, 0.1, -0.5], lf: [0.13, 0.09, 0.12 + go * 0.2], rf: [-0.13, 0.09, -0.08], lt: [0.1, 0, 0], rt: [-0.4, 0, 0] }), g: [-0.27, 0.88, 0.16], d: [-0.12, -0.97, 0.16], f: [0, 0, 1] }; };
