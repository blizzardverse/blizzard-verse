import { B, BONES, Body, LEN, NB, STAND, play, pose, put, type Clip, type Goal, type Keys, type Pose, type V3 } from "../../engine/body";
import { HEADS, type People, type Person } from "../../engine/people";
import * as ACT from "./act";
import { CREASE, STUMPS, short, spins, type P3 } from "./ball";
import * as BAT from "./bat";
import type { Job, Live, Man, Runner } from "./live";
import { TEAMS, type Player, type Team } from "./teams";
/* The people of a match: eleven in the field, two batters and the one on his way, two umpires. Each body goes from recorded walking, running and waiting into the movements of cricket and back,
   looks where a person would look, blinks, breathes, shouts. What has to happen when is decided in live.ts; here it is acted. */
const LADDER: [string, number, number][] = [["stroll", 0.82, 0.205], ["walk", 1.35, 0.188], ["jog", 2.53, 0.25], ["run", 3.08, 0.261], ["sprint", 5.83, 0.722]];
const ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k)), wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), rnd = Math.random, PO = new Float32Array(LEN);
export interface Act { k: Keys; /** Second in the movement now, how fast it goes. */ t: number; sp: number; /** Keeps the last pose instead of ending. */ stay?: boolean; /** Changes the pose of the moment. */ mod?: (p: Pose, t: number) => void; end?: () => void; id: string; still?: boolean }
export class Actor {
  private snap = new Body(); private tmp = new Body(); private tm2 = new Body(); private fadeT = 1; private fadeD = 0.2; private key = "";
  phase = rnd(); v = 0; vShown = 0; mirror = false; act: Act | null = null; hold: Pose | null = null; holdId = ""; clip: { c: Clip; t: number; id: string; sp: number; from: number; to: number; loop: boolean } | null = null; look: V3 | null = null; private lookNow: V3 = [0, 1.6, 5]; private lookW = 0; lookGain = 1; jaw = 0; smile = 0; private jawNow = 0; private blinkT = rnd() * 4; private idleT = rnd() * 9; private idle = "idle"; private idleS = rnd() * 9; fidget = true; bat: "none" | "carry" = "none"; hat: "head" | "hand" = "head"; batLow = 0.25; private lean = 0; private yaw0 = 0; go: { x: number; z: number; v: number; yaw?: number; end?: () => void } | null = null; private bre = rnd() * 6; talk = 0; free = true;
  constructor(public p: Person, private C: Record<string, Clip>) {}
  /** Starts a movement. */
  do(k: Keys, id: string, o: Partial<Act> & { fade?: number } = {}) { this.act = { k, t: k[0]![0], sp: 1, id, ...o }; this.change(`a:${id}`, o.fade ?? 0.16); return this.act; }
  /** Stands in a pose until told otherwise. */
  pose(p: Pose | null, id = "", fade = 0.25) { this.hold = p; this.holdId = id; this.act = null; this.clip = null; this.change(p ? `h:${id}` : "l", fade); }
  /** Plays a recording. */
  play(id: string, o: { from?: number; to?: number; sp?: number; loop?: boolean; fade?: number } = {}) { const c = this.C[id]!; this.clip = { c, t: o.from ?? 0, id, sp: o.sp ?? 1, from: o.from ?? 0, to: o.to ?? c.dur, loop: !!o.loop }; this.act = null; this.hold = null; this.change(`c:${id}${rnd()}`, o.fade ?? 0.3); }
  rest(fade = 0.3) { this.act = null; this.hold = null; this.clip = null; this.change("l", fade); }
  walkTo(x: number, z: number, v = 1.3, yaw?: number, end?: () => void) { this.go = { x, z, v, yaw, end }; if (this.hold || this.clip) this.rest(0.3); }
  private change(key: string, fade: number) { if (key === this.key) return; this.key = key; this.snap.copy(this.p.body); this.fadeT = 0; this.fadeD = Math.max(0.01, fade); }
  /** Puts him somewhere at once, with no blending from before. */
  jump(x: number, z: number, yaw: number) { this.p.at(x, z, yaw, 0); this.fadeT = 9; this.key = "?"; this.v = this.vShown = 0; this.act = null; this.hold = null; this.clip = null; this.go = null; this.look = null; this.lookW = 0; this.jaw = 0; this.smile = 0; this.yaw0 = yaw; this.bat = this.bat; this.talk = 0; }
  /** The body stays where it is in the world while the person's own origin moves under it. */
  reroot(x: number, z: number, yaw: number, fade = 0.25) { const p = this.p; this.p.body.rebase(p.x, p.z, p.yaw, x, z, yaw); p.x = x; p.z = z; p.yaw = yaw; this.yaw0 = yaw; this.key = "?"; this.act = null; this.hold = null; this.clip = null; this.change("l", fade); }
  /** World place of the hips on the ground, for that. */
  under(): [number, number] { const w = this.p.world(this.p.body.hip); return [w[0], w[2]]; }
  /** Recorded steps at speed v into a body. */
  steps(b: Body, v: number, ph: number) { let i = 0; while (i < LADDER.length - 2 && v > LADDER[i + 1]![1]) i++; const [n0, v0, p0] = LADDER[i]!, [n1, v1, p1] = LADDER[i + 1]!, k = Math.max(0, Math.min(1, (v - v0) / (v1 - v0))), a = this.C[n0]!, c = this.C[n1]!; a.at((ph + p0) * a.dur, this.tmp); if (k < 0.02) return b.copy(this.tmp); c.at((ph + p1) * c.dur, this.tm2); return b.blend(this.tmp, this.tm2, k); }
  /** Cycles a second at speed v. */
  cadence(v: number) { let i = 0; while (i < LADDER.length - 2 && v > LADDER[i + 1]![1]) i++; const [n0, v0] = LADDER[i]!, [n1, v1] = LADDER[i + 1]!, k = Math.max(0, Math.min(1, (v - v0) / (v1 - v0))), l0 = v0 * this.C[n0]!.dur, l1 = v1 * this.C[n1]!.dur; return v / (l0 + (l1 - l0) * k); }
  update(dt: number, breathe = true) {
    const p = this.p, b = p.body; this.bre += dt; if (this.go) { const g = this.go, dx = g.x - p.x, dz = g.z - p.z, d = Math.hypot(dx, dz), stop = this.v * this.v / 5; if (d < 0.06 + this.v * dt) { this.go = null; this.v = 0; if (g.yaw !== undefined) this.turnTo = g.yaw; g.end?.(); } else { const want = d < stop + 0.15 ? Math.max(0.5, g.v * 0.4) : g.v; this.v += Math.max(-5 * dt, Math.min((g.v > 3 ? 5 : 2.6) * dt, want - this.v)); const yaw = Math.atan2(dx, dz), t = wrap(yaw - p.yaw); p.yaw += t * Math.min(1, dt * (g.v > 3 ? 9 : 5)); const k = Math.max(0.15, Math.cos(t)); p.x += (dx / d) * this.v * dt * k; p.z += (dz / d) * this.v * dt * k; } }
    else if (this.turnTo !== null) { const t = wrap(this.turnTo - p.yaw); if (Math.abs(t) < 0.02) this.turnTo = null; else { p.yaw += Math.sign(t) * Math.min(Math.abs(t), dt * 3.2); this.vShown = Math.max(this.vShown, 0.45); } }
    this.vShown += (this.v - this.vShown) * Math.min(1, dt * 9); let grown = b;
    if (this.act) { const a = this.act; a.t += dt * a.sp; const end = a.k[a.k.length - 1]![0]; play(a.k, a.t, PO); a.mod?.(PO, a.t); this.solve(b, PO); if (a.t >= end && !a.stay) { this.act = null; a.end?.(); if (!this.act && !this.hold && !this.clip) this.change("l", 0.35); } }
    else if (this.hold && this.vShown < 0.25) { PO.set(this.hold); if (breathe) { const s = Math.sin(this.bre * 1.7), w = Math.sin(this.bre * 0.43); PO[1]! += s * 0.0035; PO[7]! += s * 0.012; PO[0]! += w * 0.008; PO[5]! += w * 0.008; } this.solve(b, PO); this.after(b); }
    else if (this.clip) { const c = this.clip; c.t += dt * c.sp; if (c.t > c.to) { if (c.loop) c.t = c.from + (c.t - c.to); else { this.clip = null; this.change("l", 0.4); } } c.c.at(Math.min(c.t, c.to), b); if (this.vShown > 0.3) this.legs(b, dt); this.after(b); }
    else if (this.vShown > 0.12) { this.phase = (this.phase + dt * this.cadence(Math.max(0.5, this.vShown))) % 1; this.steps(b, Math.max(0.6, this.vShown), this.phase); if (this.vShown < 0.6) { this.C[this.idle]!.at(this.idleS, this.tmp); b.blend(this.tmp, b, ease((this.vShown - 0.12) / 0.48)); } const y = wrap(p.yaw - this.yaw0) / Math.max(dt, 1e-3); this.lean += (Math.max(-0.22, Math.min(0.22, y * this.vShown * 0.012)) - this.lean) * Math.min(1, dt * 6); this.after(b); }
    else { this.idleS += dt; this.idleT -= dt; if (this.idleT < 0) { const L = this.idle === "idle" || this.idle === "still" ? (this.fidget && rnd() < 0.55 ? (["look", "stretch", "loose", "leg", "dust", "face", "look"] as const)[Math.floor(rnd() * 7)]! : rnd() < 0.5 ? "idle" : "still") : rnd() < 0.6 ? "idle" : "still"; this.idle = L; this.idleS = 0; this.idleT = L === "idle" || L === "still" ? 3 + rnd() * 6 : this.C[L]!.dur - 0.35; this.snap.copy(b); this.fadeT = 0; this.fadeD = 0.45; } this.C[this.idle]!.at(this.idleS, b); this.after(b); }
    grown = b; if (this.fadeT < this.fadeD) { this.fadeT += dt; const k = ease(this.fadeT / this.fadeD); if (k < 1) { b.blend(this.snap, b, k); } } this.yaw0 = p.yaw; this.gaze(dt, grown);
  }
  turnTo: number | null = null; private pull = 0;
  /** Running legs under a recorded upper body. */
  private legs(b: Body, dt: number) { this.phase = (this.phase + dt * this.cadence(this.vShown)) % 1; this.steps(this.snapL, this.vShown, this.phase); b.blend(this.snapL, b, 1, UP); }
  private snapL = new Body();
  private solve(b: Body, g: Pose) { if (this.mirror) { this.tmp.solve(g); b.mirror(this.tmp); } else b.solve(g); }
  private after(b: Body) { if (this.bat === "carry") b.carryBat(this.mirror ? "L" : "R", this.batLow + Math.max(0, 1 - this.vShown / 1.6) * 1.1); }
  /** Head, eyes, lids, mouth. */
  private gaze(dt: number, b: Body) {
    const p = this.p; this.blinkT -= dt; if (this.blinkT < -0.14) this.blinkT = 1.6 + rnd() * 4.4; const blink = this.blinkT < 0 ? 1 - Math.abs(this.blinkT + 0.07) / 0.07 : 0; this.pull += ((this.look ? this.lookGain : 0) - this.pull) * Math.min(1, dt * 6); this.lookW = this.pull;
    if (this.look) { const l = p.local(this.look), n = this.lookNow, k = Math.min(1, dt * 14); for (let i = 0; i < 3; i++) n[i]! += (l[i]! - n[i]!) * k; } if (this.lookW > 0.02) b.aim(this.lookNow, this.lookW); if (this.hat === "head") b.wearHat(); else b.holdHat(this.mirror ? "R" : "L");
    /* A shout opens the mouth; words move it. */ const speak = this.talk > 0 ? 0.25 + 0.35 * Math.abs(Math.sin(this.bre * 9.1) * Math.sin(this.bre * 5.3 + 1)) : 0; this.talk = Math.max(0, this.talk - dt); const j = Math.max(this.jaw, speak); this.jawNow += (j - this.jawNow) * Math.min(1, dt * 16); b.face(this.jawNow, this.smile, blink, 0, 0); b.fk(); b.p.set(b.batAt, BATB); if (this.hat === "hand") b.holdHat(this.mirror ? "R" : "L");
  }
}
const BATB = B.bat! * 3, UP = new Uint8Array(NB).map((_, i) => (/thigh|calf|foot|toe|pelvis|^spine$/.test(BONES[i]!) ? 0 : 1));

/* ------------------------------------------------ everyone together ------------------------------------------------ */
export type Moment = "ready" | "ball" | "after";
export const BATZ = CREASE + 0.11, GUARD = 0.35;
export class Cast {
  field: Actor[] = []; bat: Actor[] = []; ump: Actor[] = []; all: Actor[] = []; striker!: Actor; other!: Actor; spare!: Actor; live: Live | null = null; private runT: { z: number; ph: number }[] = []; private t0 = -3; round = false; private hands: { a: Actor; s: "L" | "R" } | null = null; private shotKey = ""; mood = 0; ballSeen: V3 | null = null; private thrown = new WeakMap<Man, number>(); lamps = 0;
  constructor(public P: People, C: Record<string, Clip>) {
    for (let i = 0; i < 11; i++) this.field.push(new Actor(P.add({ build: "fielder", side: 0, head: 0, hat: "cap" }), C)); for (let i = 0; i < 3; i++) this.bat.push(new Actor(P.add({ build: "batter", side: 1, head: 0, hat: "cap" }), C)); for (let i = 0; i < 2; i++) this.ump.push(new Actor(P.add({ build: "umpire", side: 0, head: 10 + i, hat: "sun" }), C)); this.all = [...this.field, ...this.bat, ...this.ump]; [this.striker, this.other, this.spare] = this.bat as [Actor, Actor, Actor]; for (const a of this.bat) { a.bat = "carry"; a.fidget = false; }
  }
  /** New sides: faces, skin, names, numbers and shirts. */
  dress(field: Team, bat: Team, fieldKit: "strip" | "away", batKit: "strip" | "away") { const P = this.P; P.strip(0, field[fieldKit]); P.strip(1, bat[batKit]); [field, bat].forEach((t, s) => t.players.forEach((p, i) => P.label(s * 11 + i, p.name.split(" ").slice(1).join(" ").toUpperCase(), String(p.no)))); field.players.forEach((p, i) => { const L = this.field[i]!.p.look, sun = !p.keeper && !!HEADS[p.head]!.bare && (i * 7 + field.id.length + field.players[0]!.no) % 4 === 0; Object.assign(L, { build: p.keeper ? "keeper" : "fielder", side: 0, head: p.head, tone: p.tone, cell: i, hat: p.keeper ? "cap" : sun ? "sun" : "cap", size: tall(p) }); this.field[i]!.mirror = p.leftArm; }); }
  /** A batter's looks. */
  batter(a: Actor, p: Player, i: number) { Object.assign(a.p.look, { build: "batter", side: 1, head: p.head, tone: p.tone, cell: 11 + i, hat: "cap", size: tall(p) }); a.mirror = p.left; a.hat = "head"; a.bat = "carry"; a.p.hatOn = true; a.p.bat = true; }
  actorOf(m: Man) { return this.field[m.i]!; }

  /** Everyone to his place for the next ball. */
  place(l: Live, wait: number, round = false) {
    this.live = l; this.round = round; this.hands = null; this.shotKey = ""; const h = l.left ? -1 : 1, S = this.striker, O = this.other, bs = (l.bowler.leftArm ? -1 : 1) * (round ? -1 : 1); this.batter(S, l.a.p, l.a.i); this.batter(O, l.b.p, l.b.i); this.spare.p.on = false; for (const a of this.all) if (a !== this.spare) a.p.on = true; /* the bowler has given his hat to the umpire */ const bowls = this.actorOf(l.bowlerMan); for (const a of this.field) a.p.hatOn = a !== bowls || !HEADS[a.p.look.head]!.bare;
    S.jump(-GUARD * h, BATZ, (h * Math.PI) / 2); S.pose(BAT.STANCE, "stance", 0.01); S.look = [0, 1.7, -CREASE - 8]; O.jump(-1.55 * bs, -CREASE - 0.35, 0.35 * bs); O.pose(ACT.LEAN, "lean", 0.01); O.look = [0, 1.2, CREASE];
    for (const m of l.men) { const a = this.actorOf(m); if (m.role === "bowler") continue; const out = Math.hypot(m.home[0], m.home[1] - CREASE); if (m.role === "keeper") { a.jump(m.home[0], m.home[1], Math.PI); a.pose(out < 5 ? ACT.CROUCH : ACT.KNEES, out < 5 ? "crouch" : "knees", 0.01); } else if (m.spot.includes("slip")) { a.jump(m.home[0], m.home[1], Math.atan2(-m.home[0] * 0.4, CREASE - 4 - m.home[1])); a.pose(ACT.KNEES, "knees", 0.01); } else { const y = Math.atan2(-m.home[0], CREASE - m.home[1]), back = out > 45 ? 1.2 : 2.6; a.jump(m.home[0] - Math.sin(y) * back, m.home[1] - Math.cos(y) * back, y); if (rnd() < 0.35 && out < 45) a.pose(ACT.KNEES, "knees", 0.01); } a.look = [0, 1.4, 0]; m.x = a.p.x; m.z = a.p.z; m.yaw = a.p.yaw; }
    this.ump[0]!.jump(0.28 * bs * -1 - 0.35 * bs, -STUMPS - 2.1, 0); this.ump[0]!.pose(ACT.WAIT, "wait", 0.01); this.ump[1]!.jump(-h * 23, CREASE + 0.2, (h * Math.PI) / 2); this.ump[1]!.pose(ACT.WAIT, "wait", 0.01); for (const u of this.ump) u.look = [0, 1.2, CREASE];
    /* The run-up, worked back from the leap. */ const D = ACT.BOWL[l.bowler.how], Tr = spins(l.bowler.how) ? 1.35 : l.bowler.how === "medium" ? 2.05 : 2.45, N = 120; this.t0 = D.from - Tr; const vs = Array.from({ length: N + 1 }, (_, i) => D.speed * ease(Math.min(1, (i / N) * 1.55 + 0.06))), bw = this.actorOf(l.bowlerMan); let z = D.z, ph = 0.167 - 0.722 + 0.02 + 1; const T: { z: number; ph: number }[] = new Array(N + 1); for (let i = N; i >= 0; i--) { T[i] = { z, ph }; const v = vs[i]!; z -= (v * Tr) / N; ph -= (bw.cadence(Math.max(0.6, v)) * Tr) / N; } this.runT = T; bw.jump(0.78 * bs, -CREASE + T[0]!.z, 0); bw.mirror = l.bowler.leftArm; bw.look = [0, 1.2, CREASE]; bw.pose(null); this.hands = { a: bw, s: l.bowler.leftArm ? "L" : "R" }; l.t = this.t0 - wait; l.free = D.to; for (const a of this.all) a.update(0.016);
  }
  /** Seconds of run-up before the ball is let go. */
  get lead() { return -this.t0; }
  /** Where the ball is, for eyes and camera. */
  ball(): V3 { const l = this.live; if (!l) return [0, 1, 0]; if (this.hands) { const { a, s } = this.hands; return a.p.world(a.p.body.palm(s)); } return l.ballAt(); }
  give(a: Actor | null, s: "L" | "R" = "R") { this.hands = a ? { a, s } : null; }

  update(dt: number, alive: boolean) {
    const l = this.live; if (l && alive) this.act(dt, l); for (const a of this.all) if (a.p.on) a.update(dt);
  }
  private act(dt: number, l: Live) {
    const t = l.t, ball = (this.ballSeen = this.ball()); this.bowler(l, t, dt); this.bats(l, t, dt, ball); for (const m of l.men) if (m.role !== "bowler" || t > ACT.BOWL[l.bowler.how].to) this.fielder(l, m, t, ball); this.umpires(l, t, ball);
    /* who has the ball */ if (t >= 0 && this.hands?.a === this.actorOf(l.bowlerMan) && !l.holder) this.hands = null; if (l.holder && t > 0) { const a = this.actorOf(l.holder); if (this.hands?.a !== a) this.hands = { a, s: a.mirror ? "L" : "R" }; } else if (t > 0 && this.hands) this.hands = null;
  }

  /* -------------------------------- bowler -------------------------------- */
  private bowler(l: Live, t: number, dt: number) {
    const D = ACT.BOWL[l.bowler.how], a = this.actorOf(l.bowlerMan), p = a.p, z0 = -CREASE; if (t > D.to) { if (a.act?.id === "bowl") { const y = 0; a.reroot(p.x, z0 + D.zTo, y, 0.22); a.v = D.vTo; a.phase = 0.9; l.bowlerMan.x = p.x; l.bowlerMan.z = p.z; l.bowlerMan.v = D.vTo; l.bowlerMan.yaw = 0; } return; }
    if (t < this.t0) { /* at the top of his mark: polishes the ball, looks up */ if (a.v === 0 && !a.clip) { a.play("idle", { loop: true, fade: 0.3 }); } return; }
    if (t < D.from) { const k = ((t - this.t0) / (D.from - this.t0)) * 120, i = Math.min(119, Math.floor(k)), u = k - i, A = this.runT[i]!, C = this.runT[i + 1]!, z = z0 + A.z + (C.z - A.z) * u, v = Math.max(0.2, (z - p.z) / Math.max(dt, 1e-3)); if (a.clip) a.rest(0.25); p.z = z; a.v = v; a.vShown = v; a.phase = (((A.ph + (C.ph - A.ph) * u) % 1) + 1) % 1 - dt * a.cadence(Math.max(0.5, v)); a.lookGain = 0.75; return; }
    if (a.act?.id !== "bowl") { a.reroot(p.x, z0, 0, 0.01); a.v = 0; a.vShown = 0; const from = D.from, zf = D.z, sp = D.speed, ph0 = this.runT[120]!.ph; const X = this.mix; a.do(D.k, "bowl", { fade: 0.01, t: t, mod: (g, s) => { /* the last strides of the run flow into the leap */ X.k = 1 - ease((s - from) / 0.17); X.z = zf + (s - from) * sp; X.ph = ph0 + (s - from) * a.cadence(sp); X.v = sp; void g; } }); a.lookGain = 1; }
    a.act!.t = t - dt; /* the clock of the ball leads */
  }
  private mix = { k: 0, z: 0, ph: 0, v: 5 }; private runB = new Body();
  /** After the bodies moved: the run still in the bowler's legs. */
  late() { const l = this.live; if (!l) return; const a = this.actorOf(l.bowlerMan), X = this.mix; if (a.act?.id === "bowl" && X.k > 0.001) { a.steps(this.runB, X.v, ((X.ph % 1) + 1) % 1); this.runB.hip[2]! += X.z; this.runB.fk(); a.p.body.blend(a.p.body, this.runB, X.k); a.p.body.wearHat(); } }

  /* -------------------------------- batters -------------------------------- */
  private bats(l: Live, t: number, dt: number, ball: V3) {
    const S = this.striker, h = l.left ? -1 : 1, s = l.swing, D = ACT.BOWL[l.bowler.how]; S.jaw = 0; if (t > 0) { S.look = ball; this.other.look = ball; }
    if (l.runs === 0 && !l.running) {
      if (t < -0.55) { /* taps the bat, settles */ if (S.hold && !S.act) { const k = (t * 1.35) % 1; if (Math.abs(k + 0.5) < 0.02 && t < -0.9) S.do([[0, BAT.STANCE], [0.16, BAT.TAP], [0.30, BAT.STANCE, "stop"], [0.42, BAT.TAP], [0.55, BAT.STANCE, "stop"]], `tap${Math.floor(t * 1.35)}`, { fade: 0.05, end: () => S.pose(BAT.STANCE, "stance", 0.05) }); } }
      else if (t < 0.10 && S.act?.id !== "up") S.do([[-0.55, BAT.STANCE], [-0.12, BAT.READY, "stop"], [0.2, BAT.READY, "stop"]], "up", { t, stay: true, fade: 0.08 });
      else if (t >= 0.10 && l.path) {
        const pressed = !!s, back = short(l.read), shot = s ? s.shot : back ? "punch" : "straight", K = BAT.SHOTS[shot as BAT.ShotName], id = s ? `shot:${s.shot}` : back ? "back" : "front", dead = l.result && !s;
        if (!pressed && t > l.read.t - 0.06 && !dead) { if (S.act?.id !== "leave") S.do(l.read.y > 1.45 && Math.abs(l.read.off) < 0.4 ? BAT.DUCK : BAT.LEAVE, "leave", { t: -0.16, stay: true, fade: 0.14 }); }
        else if (!pressed && !dead) { const m = Math.max(0.05, l.read.t - 0.62), k = Math.max(0, Math.min(1, (t - m) / 0.36)); if (S.act?.id !== id) S.do(K.k, id, { sp: 0, stay: true, fade: 0.12 }); S.act!.t = -0.60 + 0.27 * k; }
        else if (pressed && this.shotKey !== id) {
          this.shotKey = id; const at = l.meeting(s.shot).at, hit = s.hit!.how !== "miss", loc = S.p.local(at); if (S.mirror) loc[0] = -loc[0]; const f = K.k.find((x) => x[0] === 0) ?? K.k.find((x) => Math.abs(x[0]) < 0.03)!, near = hit ? 1 : 0.8, dy = Math.max(-0.62, Math.min(0.62, loc[1] - K.at[1])) * near, dz = Math.max(-0.75, Math.min(0.80, loc[2] - K.at[2])) * near + (hit ? 0 : 0.05), dx = Math.max(-0.35, Math.min(0.35, loc[0] - K.at[0])) * near; void f; const press = s.pressed, arr = s.arrive, from = S.act && (S.act.id === "front" || S.act.id === "back") ? S.act.t : -0.36, s0 = Math.max(-0.36, Math.min(-0.22, from));
          S.do(K.k, id, { sp: 0, stay: true, fade: 0.10, mod: (g, q) => { const w = q < 0 ? ease((q + 0.30) / 0.28) : 1 - ease(q / 0.42), st = K.step * dz; g[56]! += dx * w; g[57]! += dy * w; g[58]! += dz * w; const fw = q < 0 ? ease((q + 0.34) / 0.22) : 1; g[2]! += st * 0.55 * fw; if (K.foot === "front") g[26]! += st * fw; else { g[29]! += st * fw; g[26]! += st * 0.6 * fw; } g[1]! += Math.max(-0.14, Math.min(0.06, dy * 0.24)) * w; } }); (S.act as any).warp = { press, arr, s0 };
        }
        const wp = (S.act as any)?.warp as { press: number; arr: number; s0: number } | undefined; if (wp && S.act) S.act.t = t < wp.arr ? wp.s0 * (1 - Math.max(0, (t - wp.press) / Math.max(0.05, wp.arr - wp.press))) : t - wp.arr;
      }
      /* the partner walks in with the bowler */ const O = this.other; if (t > -0.35 && t < 1.4 && !O.go && O.hold) { O.rest(0.3); O.walkTo(O.p.x, -CREASE + 1.5, 1.5); }
    }
    this.runners(l, dt, h);
  }
  private runners(l: Live, dt: number, h: number) {
    const bs = l.bowlerMan.p.leftArm ? -1 : 1, lane = [bs * 1.5, -bs * 1.5] as const; [this.striker, this.other].forEach((a, i) => {
      const r: Runner = i ? l.b : l.a; if (!l.running && !(l.runs && !l.dead)) { if (a.act?.id === "run") a.rest(); return; } const x = lane[i]!, dir = r.end ? -1 : 1, back = (l as unknown as { backing: boolean }).backing, z = r.end ? CREASE - r.s * 2 * CREASE : -CREASE + r.s * 2 * CREASE, p = a.p; if (!a.free) return; if (l.running) { if (a.act || a.hold || a.clip) a.rest(0.22); a.go = null; } const dx = x - p.x, dz = z - p.z, vmax = Math.max(2.4, r.v * 1.35), mv = Math.min(vmax * dt, Math.abs(dz)), side = Math.min(2.6 * dt, Math.abs(dx)); p.x += Math.sign(dx) * side; const pz = p.z; p.z += Math.sign(dz) * mv; const v = Math.abs(p.z - pz) / Math.max(dt, 1e-3), yaw = (back ? -dir : dir) > 0 ? 0 : Math.PI; a.v = v > 0.4 ? v : 0; if (v > 0.4 || l.running) p.yaw += wrap(yaw + (Math.sign(dir) * Math.max(-0.35, Math.min(0.35, dx * 0.25))) - p.yaw) * Math.min(1, dt * 10); a.batLow = 0.25; void h;
      /* stretches the bat over the line when it is close */ const left = (1 - r.s) * 2 * CREASE; if (l.running && !back && left < 2.6 && left > 1.1 && l.flying && l.flying.end !== r.end && a.act?.id !== "ground" && Math.abs(l.flying.t1 - l.t) < 0.6) { a.do(ACT.GROUND, "ground", { fade: 0.1 }); }
    });
  }

  /* -------------------------------- fielders -------------------------------- */
  private fielder(l: Live, m: Man, t: number, ball: V3) {
    const a = this.actorOf(m), p = a.p, slip = m.spot.includes("slip"), up = m.role === "keeper" && m.home[1] < STUMPS + 4; a.look = l.holder === m && !l.running ? null : ball; a.lookGain = 0.9; if (a.free === false) return;
    if (t < 0.02 && m.role !== "bowler") {
      if (m.role === "keeper") { if (t > this.t0 * 0.55 && a.holdId !== "crouch") a.pose(ACT.CROUCH, "crouch", 0.45); } else if (slip) { if (t > this.t0 * 0.5 && a.holdId !== "slip") a.pose(ACT.SLIP, "slip", 0.5); }
      else if (t > this.t0 * 0.75 && !a.go && a.holdId !== "set" && t < -0.3) { const [x, z] = m.home; a.walkTo(x, z, 1.25); } else if (t > -0.28 && a.holdId !== "set") { a.go = null; a.v = 0; a.pose(ACT.SET, "set", 0.32); } m.x = p.x; m.z = p.z; m.yaw = p.yaw; return;
    }
    if (m.role === "keeper" && t > l.path.bounce - 0.05 && a.holdId === "crouch" && !m.job) a.pose(ACT.RISE, "rise", up ? 0.34 : 0.28);
    const j = m.job, d = m.did, busy = a.act?.id ?? "";
    if (j) { const lead = j.at - t, id = `${j.kind}${j.at.toFixed(2)}`; const T = j.kind === "stop" ? 0.42 : j.kind === "catch" || j.kind === "take" ? 0.45 : j.kind === "dive" || j.kind === "divecatch" ? 0.62 : 0; if (T && lead < T && lead > -0.1 && busy !== id) this.reach(a, m, j, id, t); if (busy === id && a.act) { a.act.t = -lead - 0.0; p.x = m.x; p.z = m.z; if (j.kind !== "dive" && j.kind !== "divecatch") p.yaw += wrap(m.yaw - p.yaw) * 0.25; return; } }
    if (d && a.act && busy === `${d.kind}${d.at.toFixed(2)}`) { a.act.t = t - d.at; const last = a.act.k[a.act.k.length - 1]![0]; if (t - d.at < last) { if (l.holder === m && m.windUp && m.windUp - t < 0.44 && d.kind !== "dive" && d.kind !== "divecatch") { /* on to the throw */ } else { p.x = m.x; p.z = m.z; return; } } if (d.kind === "dive" || d.kind === "divecatch") { const [x, z] = a.under(), yaw = a.p.yaw; a.reroot(x, z, yaw, 0.3); m.x = x; m.z = z; m.yaw = yaw; } }
    /* winding up */ if (l.holder === m && m.windUp && m.windUp - t < 0.44 && busy !== "throw") { const hard = Math.hypot(p.x, p.z - m.throwZ) > 16; a.do(hard ? ACT.THROW : ACT.FLICK, "throw", { fade: 0.16, t: Math.max(hard ? -0.42 : -0.28, t - m.windUp) }); a.v = 0; }
    if (busy === "throw" && a.act) { a.act.t = t - (m.windUp || this.thrown.get(m) || t); if (m.windUp) this.thrown.set(m, m.windUp); p.x = m.x; p.z = m.z; p.yaw += wrap(m.yaw - p.yaw) * 0.3; if (a.act.t < 0.38) return; a.rest(0.3); }
    /* legs */ if (a.hold && m.v > 0.35) a.rest(0.2); if (!a.act) { p.x = m.x; p.z = m.z; a.v = m.v; p.yaw += wrap(m.yaw - p.yaw) * (m.v > 0.5 ? 0.35 : 0.12); if (m.v < 0.1 && l.holder === m && !a.hold && m.role !== "field" && !a.clip) a.hold = null; }
  }
  private reach(a: Actor, m: Man, j: Job, id: string, t: number) {
    const p = a.p, b = j.ball, dx = b[0] - j.spot[0], dz = b[2] - j.spot[1], d = Math.hypot(dx, dz);
    if (j.kind === "dive" || j.kind === "divecatch") { const s = a.mirror ? -j.side : j.side, yaw = j.side > 0 ? Math.atan2(-dz, dx) : Math.atan2(dz, -dx), k = ACT.dive(s as 1 | -1, Math.max(1.0, d), Math.max(0.05, b[1])); p.yaw += wrap(yaw - p.yaw) * 0.6; a.do(k, id, { fade: 0.14, t: t - j.at, stay: true, sp: 0, mod: () => { p.yaw += wrap(yaw - p.yaw) * 0.3; } }); return; }
    /* facing the ball as it comes, or running on to it */ const face = j.kind === "stop" ? (m.v > 3 ? Math.atan2(dx, dz) : Math.atan2(this.ballSeen![0] - j.spot[0], this.ballSeen![2] - j.spot[1])) : Math.atan2(this.ballSeen![0] - j.spot[0], this.ballSeen![2] - j.spot[1]); m.yaw = d > 0.12 && j.kind === "stop" ? Math.atan2(dx, dz) : face; const c = Math.cos(m.yaw), s = Math.sin(m.yaw), loc: P3 = [dx * c - dz * s, b[1], dx * s + dz * c]; if (a.mirror) loc[0] = -loc[0]; loc[2] = Math.max(0.28, loc[2]);
    const k = j.kind === "stop" ? ACT.pickup([loc[0], Math.max(0.04, b[1]), loc[2]], m.v < 4) : ACT.take([loc[0], Math.max(0.12, Math.min(2.3, b[1])), Math.max(0.34, loc[2])]); a.do(k, id, { fade: 0.18, t: t - j.at, stay: true, sp: 0 });
  }

  /* -------------------------------- umpires -------------------------------- */
  private umpires(l: Live, t: number, ball: V3) { const [u, v] = this.ump as [Actor, Actor]; if (t < 0 && t > this.t0 * 0.6 && u.holdId === "wait") { u.pose(ACT.STOOP, "stoop", 0.6); v.pose(ACT.STOOP, "stoop", 0.7); } if (t > 1.1 && u.holdId === "stoop") { u.pose(ACT.WAIT, "wait", 0.6); v.pose(ACT.WAIT, "wait", 0.7); } u.look = v.look = t > 0 ? ball : [0, 1, CREASE]; if (u.act?.id === "signal") u.look = null; void l; }
  /** True while somebody has the ball in his hand. */
  get holding() { return !!this.hands; }

  /* -------------------------------- between the balls -------------------------------- */
  /** Movements that waited for the clock of the ball run out by themselves. */
  loosen() { for (const a of this.all) { const q = a.act; if (q && (q.stay || q.sp === 0)) { q.stay = false; q.sp = 1; if (q.id === "stoop") a.pose(ACT.WAIT, "wait", 0.5); } if (a.holdId === "crouch" || a.holdId === "rise" || a.holdId === "slip" || a.holdId === "set" || a.holdId === "stoop") a.rest(0.5); a.v = Math.min(a.v, 2); a.free = true; } for (const u of this.ump) if (!u.act) u.pose(ACT.WAIT, "wait", 0.5); }
  near(x: number, z: number, not: Actor[] = []) { return this.field.filter((a) => !not.includes(a) && a.p.on).sort((a, b) => Math.hypot(a.p.x - x, a.p.z - z) - Math.hypot(b.p.x - x, b.p.z - z)); }
  /** "How's that!" */
  appeal(l: Live) { for (const a of [this.actorOf(l.bowlerMan), this.actorOf(l.keeper), ...l.men.filter((m) => m.spot.includes("slip") || m.spot === "point" || m.spot === "midwicket").map((m) => this.actorOf(m))]) { if (a.act?.id === "bowl") continue; const p = a.p, to = Math.atan2(-p.x, -STUMPS - 2 - p.z); a.go = null; a.v = 0; a.turnTo = to; a.look = [0, 1.6, -STUMPS - 2.1]; a.do(ACT.APPEAL, "appeal", { fade: 0.2 }); a.jaw = 0; } }
  rue(m: Man) { const a = this.actorOf(m); a.look = null; a.do(ACT.RUE, "rue", { fade: 0.35 }); }
  /** A wicket: he who did it leaps, the others run to him, the batter turns away. */
  wicket(l: Live, how: string, out: Actor) {
    this.loosen(); this.give(null); const by = l.result?.out?.by, hero = (how === "caught" || how === "stumped" || how === "runout") && by !== undefined ? this.field[by]! : this.actorOf(l.bowlerMan), hx = hero.p.x, hz = hero.p.z; hero.go = null; hero.v = 0; hero.look = null; hero.smile = 1; hero.talk = 2.4; hero.do(rnd() < 0.5 ? ACT.LEAP : ACT.FIST, "joy", { fade: 0.2, end: () => hero.play(rnd() < 0.5 ? "cheer5" : "cheer2", { from: rnd() < 0.5 ? 0 : 2, fade: 0.3 }) });
    this.near(hx, hz, [hero]).forEach((a, i) => { a.smile = 1; a.look = [hx, 1.5, hz]; const d = Math.hypot(a.p.x - hx, a.p.z - hz); if (i < 6) { /* the picture cuts here: the nearest are already on their way */ if (d > 10) { const f = (6.5 + i * 1.5) / d; a.p.x = hx + (a.p.x - hx) * f; a.p.z = hz + (a.p.z - hz) * f; a.p.yaw = Math.atan2(hx - a.p.x, hz - a.p.z); a.v = a.vShown = 4; } const g = i * 1.05 + rnd() * 0.3, r = 0.95 + (i % 2) * 0.35, x = hx + Math.sin(g) * r, z = hz + Math.cos(g) * r; a.talk = 1 + rnd() * 2; a.walkTo(x, z, 4.4 + rnd() * 1.8, Math.atan2(hx - x, hz - z), () => { const q = rnd(); if (q < 0.4) a.do(ACT.FIVE, "five", { fade: 0.2, end: () => a.play("clap", { fade: 0.3, loop: true }) }); else if (q < 0.7) a.pose(ACT.HUG, "hug", 0.35); else a.play("cheer4", { fade: 0.3 }); }); } else if (rnd() < 0.55) a.do(ACT.FIST, "fist", { fade: 0.25, end: () => a.play("clap", { loop: true }) }); else a.play("clap", { loop: true, sp: 0.95 + rnd() * 0.1 }); });
    out.look = null; out.go = null; out.v = 0; out.do(ACT.GONE, "gone", { fade: 0.35, end: () => { out.walkTo(out.p.x + (rnd() < 0.5 ? 14 : -14), out.p.z > 0 ? 58 : -58, 1.25); } }); const o = out === this.striker ? this.other : this.striker; o.go = null; o.v = 0; o.rest(0.4); o.look = out.p.world([0, 1.5, 0]);
  }
  /** Runs worth a smile: the batters meet in the middle, the bowler does not like it. */
  glad(l: Live, six: boolean) {
    this.loosen(); const S = this.striker, O = this.other, bw = this.actorOf(l.bowlerMan); S.look = null; O.look = null; S.smile = 0.9; O.smile = 0.8; const meet = () => { const z = (S.p.z + O.p.z) / 2, x = (S.p.x + O.p.x) / 2; S.walkTo(x + 0.1, z + 0.42, 1.5, Math.PI, () => S.do(ACT.FIVE, "five", { fade: 0.25 })); O.walkTo(x - 0.1, z - 0.42, 1.6, 0, () => O.do(ACT.FIVE, "five", { fade: 0.25 })); };
    if (six && rnd() < 0.5) S.do(ACT.ROAR, "roar", { fade: 0.35, end: meet }); else meet(); bw.look = null; if (rnd() < 0.6) bw.do(ACT.RUE, "rue", { fade: 0.4 }); else bw.play("cross", { fade: 0.4 }); for (const a of this.field) if (a !== bw && !a.act && rnd() < 0.25) a.play(rnd() < 0.5 ? "shrug" : "sad", { fade: 0.4, to: 3 });
  }
  /** Fifty or a hundred. */
  raise(a: Actor, big: boolean, bare = !!HEADS[a.p.look.head]!.bare) { this.loosen(); a.go = null; a.v = 0; a.look = null; a.smile = 1; a.turnTo = a.p.yaw + 0.6; if (bare) a.hat = "hand"; a.do(ACT.RAISE, "raise", { fade: 0.5, end: () => { a.hat = "head"; } }); const o = a === this.striker ? this.other : this.striker; o.smile = 1; o.walkTo(a.p.x + 0.9, a.p.z - 0.9, big ? 3 : 1.7, Math.atan2(a.p.x - o.p.x, a.p.z - o.p.z), () => o.pose(ACT.HUG, "hug", 0.4)); this.field.forEach((f, i) => { f.look = a.p.world([0, 1.6, 0]); if (!f.act) f.play("clap", { loop: true, from: (i * 0.29) % 2, sp: 0.92 + rnd() * 0.16 }); }); for (const u of this.ump) u.look = a.p.world([0, 1.6, 0]); }
  victory(batting: boolean): () => V3[] {
    this.loosen(); this.give(null); const S = this.striker, O = this.other;
    if (batting) { /* the striker roars, his partner comes running: the picture cuts here, so he is already on his way */
      S.go = O.go = null; S.v = 0; /* whatever they were doing: after a four they are already on their way to each other */ S.smile = O.smile = 1; S.look = O.look = null; const g = Math.atan2(O.p.x - S.p.x, O.p.z - S.p.z), ux = Math.sin(g), uz = Math.cos(g), d = Math.hypot(O.p.x - S.p.x, O.p.z - S.p.z); if (d > 8) { O.p.x = S.p.x + ux * 8; O.p.z = S.p.z + uz * 8; O.p.yaw = g + Math.PI; O.v = O.vShown = 3.4; }
      S.turnTo = g; S.do(ACT.ROAR, "roar", { fade: 0.3, end: () => S.pose(ACT.HUG, "hug", 0.35) }); O.walkTo(S.p.x + ux * 0.62, S.p.z + uz * 0.62, 3.6, g + Math.PI, () => O.pose(ACT.HUG, "hug", 0.35));
      this.field.forEach((a, i) => { a.look = null; if (i % 3 === 0) a.do(ACT.RUE, "rue", { fade: 0.4, end: () => a.play("sad") }); else if (i % 3 === 1) a.play("clap", { loop: true, sp: 0.8 }); else a.play("sad"); }); return () => [S.p.world([0, 1, 0])];
    }
    const x = this.field.reduce((q, a) => q + a.p.x / 40, 0), z = this.field.reduce((q, a) => q + a.p.z / 40, 0);
    /* a ring of places, given out in the order of the sides they come from: no two run to the same spot */ const men = this.near(x, z), side = (a: Actor) => Math.atan2(a.p.x - x, a.p.z - z), ring = [...men].sort((a, b) => side(a) - side(b)), step = (Math.PI * 2) / ring.length, turn = Math.atan2(ring.reduce((q, a, k) => q + Math.sin(side(a) - k * step), 0), ring.reduce((q, a, k) => q + Math.cos(side(a) - k * step), 0));
    men.forEach((a, i) => { a.smile = 1; a.look = null; a.talk = 3 + rnd() * 3; const k = ring.indexOf(a); const d = Math.hypot(a.p.x - x, a.p.z - z), far = 2.6 + i * 1.5; if (d > far) { a.p.x = x + ((a.p.x - x) * far) / d; a.p.z = z + ((a.p.z - z) * far) / d; a.p.yaw = Math.atan2(x - a.p.x, z - a.p.z); a.v = a.vShown = 4.4; } const g = k * step + turn, r = 0.95 + (k % 3) * 0.55; a.walkTo(x + Math.sin(g) * r, z + Math.cos(g) * r, 5 + rnd() * 1.2, g + Math.PI, () => { const q = rnd(); if (q < 0.35) a.do(ACT.LEAP, "leap", { end: () => a.play("cheer2", { from: 1.5 }) }); else a.play((["cheer2", "cheer4", "cheer5", "cheer3"] as const)[i % 4]!, { from: q * 2, fade: 0.3 }); }); });
    S.play("sad"); O.play("sad"); S.look = O.look = null; return () => [[x, 1, z]];
  }
  /** Rain: everybody runs for the dressing room. */
  shelter() { this.loosen(); this.give(null); for (const a of this.all) { a.look = null; if (!a.p.on) continue; const g = 0.4 + rnd() * 0.5, x = Math.sin(g) * 78 + rnd() * 4, z = Math.cos(g) * 78 + rnd() * 4; a.walkTo(x, z, 3 + rnd() * 1.8, undefined, () => { a.p.on = false; }); } this.live = null; }
  /** Two batters come out, the field is already there. */
  walkOut(a: Player, b: Player) { const S = this.striker, O = this.other; this.batter(S, a, 0); this.batter(O, b, 1); this.live = null; this.give(null); this.spare.p.on = false; for (const x of this.all) if (x !== this.spare) x.p.on = true; S.jump(-0.55, 26, Math.PI); O.jump(0.75, 26.6, Math.PI); S.walkTo(-0.4, 11, 1.5); O.walkTo(0.6, 9, 1.55); S.rest(0.01); O.rest(0.01); this.field.forEach((f, i) => { const g = (i / 11) * 6.28, r = i < 5 ? 3.2 : 20 + i * 2.2; f.jump(Math.sin(g) * r + (i < 5 ? 6 : 0), Math.cos(g) * r - 6, g + Math.PI); f.look = null; if (i < 5) f.play(i % 2 ? "talk" : "nod", { from: i * 0.7, fade: 0.01 }); else if (i % 3 === 0) f.play("stretch", { fade: 0.01 }); else f.rest(0.01); }); this.ump[0]!.jump(-1, -12, 0); this.ump[1]!.jump(-22, 9, 1.57); for (const u of this.ump) u.pose(ACT.WAIT, "wait", 0.01); }
  /** Captains, umpire and coin in the middle. */
  tossScene(a: Team, b: Team, kitB: "strip" | "away") { this.P.strip(0, a.strip); this.P.strip(1, b[kitB]); this.live = null; this.give(null); for (const x of this.all) x.p.on = false; const cap = (x: Actor, t: Team, side: 0 | 1) => { const p = t.players[4]!.keeper ? t.players[3]! : t.players[4]!; Object.assign(x.p.look, { build: "fielder", side, head: p.head, tone: p.tone, cell: undefined, hat: "cap", size: tall(p) }); x.p.on = true; x.bat = "none"; x.mirror = false; x.hat = "head"; }; const A = this.field[0]!, B2 = this.bat[0]!, u = this.ump[0]!, v = this.ump[1]!; cap(A, a, 0); cap(B2, b, 1); A.jump(-0.95, 0.35, 1.45); B2.jump(1.0, 0.30, -1.45); u.p.on = v.p.on = true; u.jump(0.1, -0.85, 0); v.jump(0.95, -0.75, -0.3); u.pose(ACT.WAIT, "wait", 0.01); v.pose(ACT.WAIT, "wait", 0.01); A.play("nod", { fade: 0.01 }); B2.rest(0.01); A.look = [0.95, 1.6, 0.3]; B2.look = [-0.9, 1.6, 0.3]; u.look = [0, 1.2, 0.4]; v.look = [0, 1.2, 0.4]; }
  /** Before anybody chose anything: a warm-up on the field. */
  idleScene() { this.live = null; this.give(null); const T = [TEAMS[0]!, TEAMS[2]!] as const; this.dress(T[1], T[0], "strip", "strip"); this.batter(this.striker, T[0].players[0]!, 0); this.batter(this.other, T[0].players[1]!, 1); this.spare.p.on = false; this.field.forEach((f, i) => { f.p.on = true; const g = i * 2.4, r = 7 + i * 3.4; f.jump(Math.sin(g) * r, Math.cos(g) * r, i * 1.7); f.look = null; f.play((["stretch", "loose", "clap", "talk", "leg", "look"] as const)[i % 6]!, { fade: 0.01 }); }); this.striker.p.on = this.other.p.on = true; this.striker.jump(-0.5, 7, 0.6); this.other.jump(0.8, 7.6, -1.2); this.striker.play("talk", { fade: 0.01 }); this.other.play("nod", { fade: 0.01 }); this.striker.look = this.other.look = null; this.ump.forEach((u, i) => { u.p.on = true; u.jump(-2 + i * 1.1, -11, 0.4 - i); u.look = null; u.pose(ACT.WAIT, "wait", 0.01); }); }
  signal(k: keyof typeof ACT.SIGNAL, both = false) { const u = this.ump[0]!; if (u.act?.id === "signal") return; u.do(ACT.SIGNAL[k], "signal", { fade: 0.25 }); u.look = null; if (both) this.ump[1]!.do(ACT.SIGNAL[k], "signal", { fade: 0.3 }); }
}
const tall = (p: Player) => 0.965 + ((p.no * 13) % 9) * 0.009;
export { STAND, pose, put, type Goal };
