import { CREASE, DT, HALF, LOFTED, R, STUMPS, WINDOW, beyond, choose, deliver, gauss, hand, hitsWicket, isWide, lbw, meet, natural, pace, passes, pos, read, short, spins, travel, vel, within, type Air, type Hit, type Kind, type P3, type Path, type Pitched, type Read, type Rnd, type Roll, type Strip } from "./ball";
import { SHOTS, type ShotName } from "./bat";
import type { Ball } from "./match";
import type { Player } from "./teams";
/* One ball, from the bowler's mark until it is dead: flight, stroke, chase, throw, running between the wickets. Everything is worked out ahead where it can be, so people arrive in time
   and what is shown is what was decided. Seconds count from the moment the ball leaves the bowler's hand. */
export type Spot = [string, number, number];
/** Fields by name: place, degrees from straight (+ off side), metres from the bat (99 = on the rope). Nine men; keeper and bowler come on top. */
export const FIELDS: Record<string, { name: string; note: string; spots: Spot[] }> = {
  attack: { name: "Attacking", note: "Two slips, catchers in", spots: [["slip", 166, 15], ["second slip", 157, 15.5], ["point", 88, 27], ["cover", 52, 28], ["mid-off", 16, 30], ["mid-on", -17, 30], ["midwicket", -52, 28], ["fine leg", -146, 99], ["third man", 148, 99]] },
  ring: { name: "Ring", note: "Saves the single", spots: [["slip", 164, 15], ["short third", 140, 27], ["point", 92, 27], ["cover", 58, 28], ["mid-off", 20, 29], ["mid-on", -20, 29], ["midwicket", -56, 28], ["deep square leg", -92, 99], ["fine leg", -142, 99]] },
  even: { name: "Balanced", note: "Ring and ropes", spots: [["short third", 142, 27], ["point", 92, 27], ["cover", 55, 29], ["long-off", 17, 99], ["long-on", -18, 99], ["midwicket", -50, 28], ["deep midwicket", -66, 99], ["square leg", -96, 27], ["deep cover", 66, 99]] },
  spread: { name: "Defensive", note: "Five on the rope", spots: [["short third", 140, 27], ["deep point", 88, 99], ["cover", 48, 29], ["long-off", 16, 99], ["long-on", -17, 99], ["deep midwicket", -56, 99], ["midwicket", -44, 28], ["deep square leg", -96, 99], ["short fine leg", -138, 27]] },
  spin: { name: "For spin", note: "Slip and ropes", spots: [["slip", 158, 5.5], ["point", 94, 26], ["cover", 56, 27], ["long-off", 18, 99], ["long-on", -18, 99], ["midwicket", -48, 26], ["deep midwicket", -68, 99], ["square leg", -100, 26], ["short third", 134, 26]] },
};
export type JobKind = "run" | "stop" | "dive" | "catch" | "divecatch" | "chase" | "throw" | "take" | "wait";
export interface Job { kind: JobKind; /** When it happens. */ at: number; /** Where he has to be then, and where the ball is. */ spot: [number, number]; ball: P3; /** Which hand side, seen from him: +1 his left. */ side: 1 | -1; ok: boolean; from: number }
export interface Man { i: number; p: Player; role: "bowler" | "keeper" | "field"; spot: string; home: [number, number]; x: number; z: number; yaw: number; v: number; job: Job | null; /** Last finished job, for the end of its movement. */ did: Job | null; /** Second at which he will let the ball go, 0 when he will not; and where to. */ windUp: number; throwZ: number }
export interface Runner { i: number; p: Player; /** End he belongs to: 1 is the striker's end, 0 the bowler's. */ end: 0 | 1; /** Way to the other end, 0 to 1. */ s: number; v: number; out: boolean }
export type What = "release" | "bounce" | "hit" | "edge" | "miss" | "pads" | "bowled" | "keeper" | "stop" | "catch" | "drop" | "throw" | "gather" | "stumps" | "four" | "six" | "run" | "wide" | "noball" | "dead" | "appeal" | "out" | "notout" | "stumped" | "playedon" | "misfield";
export interface Ev { t: number; what: What; at?: P3; man?: Man; n?: number; text?: string }
export interface World { pitch: Strip; air: Air; /** Above 0 outside the rope. */ rope: (x: number, z: number) => number; level: number; r: Rnd }
export const RUNWAY = 2 * CREASE, LEAD = 0.22;
const reachBat = 1.15, dist = (a: number, b: number, c: number, d: number) => Math.hypot(a - c, b - d), wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Seconds to cover d metres from a standing start. */
const legs = (d: number, v = 7) => (d <= 0 ? 0 : d < (v * v) / 9.6 ? Math.sqrt((2 * d) / 4.8) : v / 4.8 + (d - (v * v) / 9.6) / v);

export class Live {
  t = -9; path!: Path; roll: Roll | null = null; t0 = 0; read!: Read; men: Man[] = []; a: Runner; b: Runner; holder: Man | null = null; flying: { from: P3; to: P3; t0: number; t1: number; man: Man; end: 0 | 1 } | null = null; events: Ev[] = []; private cursor = 0;
  swing: { shot: ShotName; dir: number; loft: boolean; pressed: number; at: number; hit: Hit | null; /** Bat reaches the ball's line. */ arrive: number } | null = null; result: Ball | null = null; dead = false; /** Whole runs made. */ runs = 0; running = false; more = false; turning = 0; private backing = false; wide = false; noball = false; plan: Job | null = null; catcher: Man | null = null; left: boolean; contact: P3 = [0, 0, 0]; private over = false; private safe = 0; hitAt = -1; brk: { t: number; end: 0 | 1 } | null = null; private asked = false; edged = false; lofted = false; judged: ReturnType<typeof lbw> | null = null; auto = true; push = 0.4; /** Second from which the bowler is a fielder again. */ free = 0.6; private lastCall = 0;
  constructor(public w: World, public bowler: Player, public bi: number, striker: [number, Player], other: [number, Player], public field: Spot[], fielders: Player[], public freeHit = false) {
    this.left = striker[1].left; this.a = { i: striker[0], p: striker[1], end: 1, s: 0, v: 0, out: false }; this.b = { i: other[0], p: other[1], end: 0, s: 0, v: 0, out: false };
    const h = this.left ? -1 : 1, rest = fielders.map((_, i) => i).filter((i) => i !== bi && !fielders[i]!.keeper), k = fielders.findIndex((p) => p.keeper), up = spins(bowler.how), kz = STUMPS + (up ? 1.05 : bowler.how === "medium" ? 10.5 : 15), at = (s: Spot): [number, number] => { const a = (s[1] * Math.PI) / 180, sx = Math.sin(a) * h, cz = -Math.cos(a); let d = s[2]; if (d > 90) { d = 40; while (w.rope(sx * d, CREASE + cz * d) < -4.5 && d < 120) d += 0.5; } return [sx * d, CREASE + cz * d]; };
    const man = (i: number, role: Man["role"], spot: string, x: number, z: number): Man => ({ i, p: fielders[i]!, role, spot, home: [x, z], x, z, yaw: Math.atan2(-x, CREASE - z), v: 0, job: null, did: null, windUp: 0, throwZ: 0 }); this.men.push(man(bi, "bowler", "bowler", 0.78 * (bowler.leftArm ? -1 : 1), -CREASE - 15), man(k, "keeper", "keeper", h * (up ? 0.12 : 0.55), kz)); field.slice(0, 9).forEach((s, n) => { const [x, z] = at(s); this.men.push(man(rest[n]!, "field", s[0], x, z)); });
  }
  get keeper() { return this.men[1]!; } get bowlerMan() { return this.men[0]!; }
  private say(what: What, o: Partial<Ev> = {}) { this.events.push({ t: this.t, what, ...o }); }
  /** What happened since the last call. */
  news(): Ev[] { const e = this.events.slice(this.cursor); this.cursor = this.events.length; return e; }

  /* -------------------------------- the delivery -------------------------------- */
  /** Decides the ball. `noball`: he overstepped. */
  bowl(d: Pitched, skill: number, noball = false) { this.path = deliver(d, this.w.pitch, this.w.air, skill, this.w.r); this.read = read(this.path, this.left, d.how); this.noball = noball || (this.read.toss && this.read.y > 1.25); }
  ballAt(t = this.t): P3 {
    if (this.flying) { const f = this.flying, k = Math.max(0, Math.min(1, (t - f.t0) / (f.t1 - f.t0))), T = f.t1 - f.t0, drop = 4.905 * T * T * k * (1 - k); return [f.from[0] + (f.to[0] - f.from[0]) * k, f.from[1] + (f.to[1] - f.from[1]) * k + drop, f.from[2] + (f.to[2] - f.from[2]) * k]; }
    if (this.holder) return [this.holder.x, 1.05, this.holder.z]; if (this.roll) return pos(this.roll, t - this.t0); return pos(this.path, Math.max(0, t));
  }
  /** Where and when this stroke would meet the ball. */
  meeting(shot: ShotName): { t: number; at: P3 } { const s = SHOTS[shot], z = CREASE + 0.11 - s.at[0] - 0.04, t = passes(this.path, z); return { t, at: pos(this.path, t) }; }
  /** The player (or the computer) swings now. `dir` null leaves the choice to the batter's instinct. `off`: across the blade; `late`: overrides the clock. */
  play(dir: number | null, loft: boolean, off = 0, late?: number, hard = 1) {
    if (this.swing || this.t < 0.02) return; const b = this.read, [c, tol] = natural(b); const d = within(b, dir ?? this.gap(c, tol, loft), loft), shot = choose(b, d, loft), m = this.meeting(shot), miss = Math.max(0, Math.abs(wrap(((d - c) * Math.PI) / 180)) * (180 / Math.PI) - tol) / 60, l = late ?? this.t + LEAD - m.t;
    /* A stroke against the line of the ball costs accuracy. */
    const across = beyond(b) ? 9 : off + (miss ? gauss(this.w.r) * 0.022 * miss + 0.036 * miss : 0), win = WINDOW[this.w.level]! * (0.90 + 0.20 * (this.a.p.bat / 90)) * (this.auto && late !== undefined ? 0.1 / WINDOW[this.w.level]! : 1); this.swing = { shot, dir: d, loft: loft || LOFTED.has(shot), pressed: this.t, at: m.t, hit: meet({ shot, dir: d, loft: loft || LOFTED.has(shot), late: l, off: across, power: this.a.p.power, hard }, b, win, this.left, this.w.r), arrive: Math.max(m.t, this.t + 0.07) }; if (this.swing.hit!.how === "miss") this.swing.arrive = this.t + LEAD;
  }
  /** Plays the ball dead at his feet, or lets it go. */
  defend(late = 0, off = 0) { if (this.swing) return; const shot: ShotName = short(this.read) ? "block" : "defend", m = this.meeting(shot), h = meet({ shot, dir: 8, loft: false, late: late * 0.55, off: off * 0.8, power: 0.2 }, this.read, 0.1, this.left, this.w.r); this.swing = { shot, dir: 8, loft: false, pressed: this.t, at: m.t, hit: h, arrive: m.t }; }
  /** The widest gap near the natural line: what a good batter sees at a glance. */
  gap(c: number, tol: number, loft: boolean): number { const h = this.left ? -1 : 1, ang = this.men.filter((m) => m.role === "field").map((m) => ({ a: (Math.atan2(m.home[0] * h, CREASE - m.home[1]) * 180) / Math.PI, d: dist(m.home[0], m.home[1], 0, CREASE) })); let best = c, top = -1e9; for (let d = c - tol * 0.8; d <= c + tol * 0.8; d += 4) { let near = 60; for (const m of ang) { const q = Math.abs(((d - m.a + 540) % 360) - 180); if (loft ? m.d > 45 : true) near = Math.min(near, q * (m.d > 45 && !loft ? 1.6 : 1)); } const v = Math.min(near, 26) - Math.abs(d - c) * 0.14; if (v > top) { top = v; best = d; } } return best; }

  /* -------------------------------- time goes on -------------------------------- */
  step(dt: number) {
    const from = this.t; this.t += dt; const t = this.t; if (this.dead) { this.move(dt); return; } if (from < 0 && t >= 0) this.say("release"); if (t < 0) { this.move(dt); return; }
    if (!this.roll && !this.over) { const p = this.path; if (from < p.bounce && t >= p.bounce) this.say("bounce", { at: pos(p, p.bounce) }); this.arrive(from, t); }
    this.chase(from, t); this.run(dt); this.move(dt);
  }
  /** Bat, pads, stumps, keeper: whichever comes first. */
  private arrive(from: number, t: number) {
    const s = this.swing, w = this.w, h = this.left ? -1 : 1;
    if (s && !this.asked && from < s.at && t >= s.at) {
      this.asked = true; const k = s.hit!; if (k.how !== "miss") {
        this.contact = pos(this.path, s.at); this.contact[1] = Math.max(0.08, this.contact[1]); this.edged = k.how === "edge" || k.how === "inside" || k.how === "top"; this.lofted = k.up > 14; this.hitAt = s.at; this.say(this.edged ? "edge" : "hit", { at: this.contact, n: k.q });
        if (k.how === "inside" && !this.freeHit && w.r() < 0.16) { this.say("playedon"); this.wicket(s.at + 0.05); return; }
        this.launch(this.contact, k.v, s.at); this.assign(s.at); return;
      }
      this.say("miss", { at: pos(this.path, s.at) });
    }
    /* Past the bat: does it strike the pads? */
    const tp = passes(this.path, CREASE + 0.05); if (from < tp && t >= tp) {
      const b = pos(this.path, tp), straight = Math.abs(b[0]) < 0.21 && b[1] < 0.80, inWay = s ? (s.shot === "pull" || s.shot === "sweep" || s.shot === "flick" || s.shot === "glance" || s.shot === "defend" || s.shot === "whip" ? 0.86 : 0.46) : 0.30, off = b[0] * h; if (straight && off > -0.24 && off < 0.17 && w.r() < inWay) {
        this.judged = lbw(this.path, this.left, b); this.say("pads", { at: b }); const j = this.judged, sure = j.out && w.r() < 0.9, shout = j.out || j.close > 0.45; this.edged = false;
        if (shout) this.say("appeal", { n: j.close }); if (sure && !this.freeHit && !this.noball) { this.finish({ runs: 0, out: { how: "lbw" } }, tp + 1.6); this.say("out", { text: "lbw" }); } else if (shout) this.say("notout", { text: j.why }); const v = vel(this.path, tp); this.launch(b, [(-h * 0.8 + w.r() - 0.5) * 3, 1.2, v[2] * -0.05 - 1.5], tp); if (!this.result) { this.legbye = true; this.assign(tp); } return;
      }
    }
    const ts = passes(this.path, STUMPS); if (from < ts && t >= ts) {
      if (hitsWicket(this.path)) { if (this.freeHit || this.noball) { this.say("stumps", { at: pos(this.path, ts), n: 1 }); this.brk = { t: ts, end: 1 }; const v = vel(this.path, ts); this.launch(pos(this.path, ts), [v[0] + (w.r() - 0.5) * 4, 2, v[2] * 0.35], ts); this.bye = true; this.assign(ts); return; } this.say("bowled", { at: pos(this.path, ts) }); this.wicket(ts); return; }
      this.wide = isWide(this.read, s ? 0.12 : 0) && !(s && s.hit!.how !== "miss"); if (this.wide) this.say("wide");
    }
    const k = this.keeper, tk = passes(this.path, k.z - 0.45), b = pos(this.path, tk), away = Math.abs(b[0] - k.x); if (tk - t < 0.55 && !k.job) k.job = { kind: away > 1.15 ? "dive" : "take", at: tk, spot: [away > 1.15 ? k.x : k.x + (b[0] - k.x) * 0.75, k.z], ball: b, side: b[0] > k.x ? -1 : 1, ok: away < 2.5 && b[1] < 2.7, from: t };
    if (from < tk && t >= tk) { if (away < 2.5 && b[1] < 2.7) { this.say("keeper", { at: b, man: k }); this.holder = k; this.over = true; const up = k.z < STUMPS + 3; if (up && s && s.hit!.how === "miss" && SHOTS[s.shot].foot === "front" && !this.freeHit && w.r() < 0.16 + (this.push > 0.7 ? 0.10 : 0)) { this.say("stumps", { at: [0, 0.6, STUMPS], man: k }); this.brk = { t: tk + 0.28, end: 1 }; this.say("stumped", { man: k }); this.finish({ runs: 0, extra: this.wide ? "wide" : undefined, out: { how: "stumped", by: k.i } }, tk + 1.1); } else this.finish(this.extra(0), tk + 0.9); } else { this.bye = true; this.launch(b, vel(this.path, tk).map((v, i) => v * (i === 1 ? 0.5 : 0.8)) as P3, tk); this.assign(tk); } }
  }
  private bye = false; private legbye = false;
  private extra(runs: number, rope = false): Ball { return { runs, ...(rope ? { rope } : {}), ...(this.wide ? { extra: "wide" as const } : this.noball ? { extra: "noball" as const } : this.legbye && runs ? { extra: "legbye" as const } : this.bye && runs ? { extra: "bye" as const } : {}) }; }
  private wicket(at: number) { this.brk = { t: at, end: 1 }; const v = vel(this.path, at), r = this.w.r; this.launch(pos(this.path, Math.max(at, passes(this.path, STUMPS - 0.05))), [v[0] * 0.5 + (r() - 0.5) * 5, 1.5 + r() * 2.5, v[2] * 0.36], at); this.say("out", { text: "bowled" }); this.finish({ runs: 0, out: { how: "bowled" } }, at + 1.15); }
  private launch(at: P3, v: P3, t: number) { this.roll = travel(at, v, this.w.air, this.w.rope); this.t0 = t; }
  private finish(b: Ball, at: number) { this.result = b; this.end = at; } private end = 1e9;

  /* -------------------------------- the field -------------------------------- */
  /** Who gets there first, and how. */
  private assign(t: number) {
    const p = this.roll!, w = this.w, react = (m: Man) => (m.role === "keeper" ? 0.16 : m.role === "bowler" ? 0.42 : m.spot.includes("slip") ? 0.16 : 0.30), fast = (m: Man) => 6.7 + ((m.i * 7) % 5) * 0.14, end = p.over >= 0 ? p.over : (p.n - 1) * DT, wait = p.over >= 0 ? end : end + 9 /* it lies there until someone comes */; let best: { m: Man; at: number; kind: JobKind; slack: number } | null = null; const all: { m: Man; at: number; kind: JobKind; slack: number }[] = [];
    for (const m of this.men) {
      let g: (typeof all)[0] | null = null, c: (typeof all)[0] | null = null, last = 1e9; const v = fast(m), re = react(m);
      for (let s = Math.max(0, t - this.t0) + 0.05; s <= wait; s += 1 / 40) {
        const b = pos(p, s), d = dist(m.x, m.z, b[0], b[2]), have = this.t0 + s - t, air = s < p.down - 0.02; if (w.rope(b[0], b[2]) > -0.05 || s > last) break;
        if (air) { if (b[1] > 2.5) continue; const slack = have - re - legs(d - 0.65, v), dv = b[1] < 1.7 ? have - re * 0.8 - legs(d - 2.0, v) : -1; if (slack >= 0 && (!c || c.kind !== "catch" || slack > c.slack)) c = { m, at: this.t0 + s, kind: "catch", slack }; else if (dv >= 0 && !c) c = { m, at: this.t0 + s, kind: "divecatch", slack: dv }; }
        else if (b[1] < 1.4) { const slack = have - re - legs(d - 0.42, v); if (slack >= 0) { g = { m, at: this.t0 + s, kind: "stop", slack }; break; } if (!g && d > 0.9 && have - re - legs(d - 1.75, v) >= 0 && b[1] < 0.8) { g = { m, at: this.t0 + s, kind: "dive", slack: 0 }; last = s + 0.5; /* better on his feet, if that is only a moment later */ } }
      }
      if (c) all.push(c); else if (g) all.push(g);
    }
    const catches = all.filter((x) => x.kind === "catch" || x.kind === "divecatch").sort((x, y) => (y.kind === "catch" ? 5 + Math.min(1, y.slack) : y.slack) - (x.kind === "catch" ? 5 + Math.min(1, x.slack) : x.slack)); best = catches[0] ?? all.sort((x, y) => x.at - y.at)[0] ?? null; for (const m of this.men) if (m !== best?.m) m.job = null;
    if (best) {
      const b = pos(p, best.at - this.t0), m = best.m, dx = b[0] - m.x, dz = b[2] - m.z, d = Math.hypot(dx, dz) || 1, dv = best.kind === "dive" || best.kind === "divecatch", keep = dv ? 1.65 : 0.42, spot: [number, number] = [b[0] - (dx / d) * Math.min(d, keep), b[2] - (dz / d) * Math.min(d, keep)], face = Math.atan2(this.contact[0] - spot[0], this.contact[2] - spot[1]), side = Math.sin(wrap(Math.atan2(b[0] - spot[0], b[2] - spot[1]) - face)) >= 0 ? 1 : -1, sp = Math.hypot(...vel(p, best.at - this.t0));
      let ok = true; if (best.kind === "catch" || best.kind === "divecatch") { const hands = 0.70 + 0.28 * Math.min(1, m.p.bat * 0.3 / 90 + 0.72), time = best.at - this.t0, soft = Math.max(0, 1 - Math.max(0, sp - 17) / 34), pr = best.kind === "catch" ? hands * (0.80 + 0.20 * Math.min(1, best.slack / 0.5)) * (0.55 + 0.45 * Math.max(soft, Math.min(1, time / 1.4))) : 0.50 * (0.4 + 0.6 * soft) * Math.min(1, time / 0.55 + 0.35); ok = w.r() < pr; this.catcher = m; } else ok = w.r() > (dv ? 0.10 : 0.012);
      m.job = { kind: best.kind, at: best.at, spot, ball: b, side: side as 1 | -1, ok, from: t }; this.plan = m.job; this.fielder = m;
    } else { this.plan = null; this.fielder = null; const e = pos(p, end); let near: Man | null = null, dd = 1e9; for (const m of this.men) { const d = dist(m.x, m.z, e[0], e[2]); if (d < dd && m.role === "field") { dd = d; near = m; } } if (near) near.job = { kind: "chase", at: this.t0 + end, spot: [e[0] * 0.985, e[2] * 0.985], ball: e, side: 1, ok: false, from: t }; }
    /* The others cover: one behind the first, bowler and keeper to the stumps, the rest walk in. */
    const goal = best ? pos(p, best.at - this.t0) : pos(p, end); const free = this.men.filter((m) => !m.job && m.role === "field").sort((x, y) => dist(x.x, x.z, goal[0], goal[2]) - dist(y.x, y.z, goal[0], goal[2])); if (free[0] && dist(free[0].x, free[0].z, goal[0], goal[2]) < 45) { const m = free[0], k = Math.hypot(goal[0], goal[2] - CREASE) || 1; m.job = { kind: "run", at: this.t + 3.5, spot: [goal[0] * (1 + 4 / k) + 2, goal[2] + ((goal[2] - CREASE) / k) * 4], ball: goal, side: 1, ok: true, from: t }; }
    const k = this.keeper, bw = this.bowlerMan; if (!k.job) k.job = { kind: "run", at: t + 1.7, spot: [this.left ? 0.3 : -0.3, STUMPS + 0.55], ball: [0, 1, CREASE], side: 1, ok: true, from: t }; if (!bw.job) bw.job = { kind: "run", at: t + 1.9, spot: [0.35, -STUMPS - 0.55], ball: [0, 1, 0], side: 1, ok: true, from: t };
  }
  fielder: Man | null = null; private nextThrow = 0;
  /** The chase, the pick-up, the throw. */
  private chase(from: number, t: number) {
    const p = this.roll; if (this.result) { if (t >= this.end) this.stop(); }
    if (p && !this.holder && !this.flying && !this.result && !this.over) {
      const over = p.over >= 0 ? this.t0 + p.over : 1e9; for (const b of p.bounces) if (from < this.t0 + b && t >= this.t0 + b) this.say("bounce", { at: pos(p, b), n: 1 });
      const j = this.plan, m = this.fielder; if (j && m && from < j.at && t >= j.at) {
        const air = j.kind === "catch" || j.kind === "divecatch"; if (air && j.ok) { this.say("catch", { at: j.ball, man: m }); this.holder = m; m.did = j; m.job = null; const legal = !this.freeHit && !this.noball && !this.bye && !this.legbye; if (legal) { this.say("out", { text: "caught", man: m }); this.finish({ runs: 0, out: { how: "caught", by: m.i } }, t + 1.0); } else { this.throwFrom(m, t + 0.8); } return; }
        if (!j.ok) { this.say(air ? "drop" : "misfield", { at: j.ball, man: m }); m.did = j; m.job = null; const v = vel(p, j.at - this.t0), r = this.w.r; this.launch([j.ball[0], Math.max(0.1, j.ball[1]), j.ball[2]], [v[0] * (air ? 0.12 : 0.55) + (r() - 0.5) * 4, air ? 1.2 : 0.8, v[2] * (air ? 0.12 : 0.55) + (r() - 0.5) * 4], t); this.assign(t + (j.kind === "dive" || j.kind === "divecatch" ? 0.5 : 0.15)); return; }
        this.say("stop", { at: j.ball, man: m, n: j.kind === "dive" ? 1 : 0 }); this.holder = m; m.did = j; m.job = null; this.throwFrom(m, t + (j.kind === "dive" ? 1.45 : m.v > 4.5 ? 0.72 : 0.60)); return;
      }
      if (from < over && t >= over) { const six = p.six && !this.bye && !this.legbye; this.say(six ? "six" : "four", { at: pos(p, p.over), n: this.distance() }); this.running = false; this.finish(this.extra(six ? 6 : 4, true), over + 1.5); return; }
    }
    if (this.holder && this.nextThrow && t >= this.nextThrow && !this.flying && !this.result) { const m = this.holder; this.nextThrow = 0; m.windUp = 0; const e = this.danger(), to: P3 = [0, 0.75, e ? STUMPS : -STUMPS], d = dist(m.x, m.z, 0, to[2]), rec = e ? this.keeper : this.bowlerMan; if (d < 2.6) { this.gather(rec, e, t); return; } const T = 0.10 + d / (d > 40 ? 26.5 : d < 12 ? 19 : 29); this.flying = { from: [m.x, 1.75, m.z], to, t0: t, t1: t + T, man: rec, end: e }; this.holder = null; m.did = { kind: "throw", at: t, spot: [m.x, m.z], ball: to, side: 1, ok: true, from: t }; m.job = null; m.yaw = Math.atan2(-m.x, to[2] - m.z); this.say("throw", { man: m, at: [m.x, 1.75, m.z] }); }
    const f = this.flying; if (f && t >= f.t1) { this.flying = null; this.gather(f.man, f.end, t); }
    if (!this.result && this.holder && !this.nextThrow && !this.flying && !this.running && t > this.safe) { this.finish(this.extra(this.runs), t + 0.35); }
  }
  /** Metres the ball carried. */
  distance() { const p = this.roll!, a = pos(p, 0); if (!p.six) { const b = pos(p, p.over >= 0 ? p.over : 0); return Math.hypot(b[0] - a[0], b[2] - a[2]); } const o = p.over, b = pos(p, o), v = vel(p, o - DT), T = (v[1] + Math.sqrt(Math.max(0, v[1] * v[1] + 19.62 * b[1]))) / 9.81; return Math.hypot(b[0] + v[0] * T * 0.86 - a[0], b[2] + v[2] * T * 0.86 - a[2]); }
  private throwFrom(m: Man, at: number) { this.nextThrow = at; m.windUp = at; m.throwZ = this.danger() * 2 * STUMPS - STUMPS; m.yaw = Math.atan2(-m.x, m.throwZ - m.z); m.v = 0; }
  /** The end with more to win: where a batter is still far from home. */
  private danger(): 0 | 1 { const m = this.holder!, near: 0 | 1 = dist(m.x, m.z, 0, STUMPS) < dist(m.x, m.z, 0, -STUMPS) + 4 ? 1 : 0; return this.running ? near : near; }
  private gather(m: Man, e: 0 | 1, t: number) {
    this.holder = m; m.x = e ? (this.left ? 0.3 : -0.3) : 0.35; m.z = e ? STUMPS + 0.45 : -STUMPS - 0.45; m.job = null; m.did = { kind: "take", at: t, spot: [m.x, m.z], ball: [0, 0.75, m.z], side: 1, ok: true, from: t }; m.yaw = e ? Math.PI : 0; this.say("gather", { man: m, at: [0, 0.75, m.z] });
    if (this.running) { /* the man running to this end */ const who = this.a.end === e ? (this.a.s > 0 && this.backing ? this.a : this.b) : this.backing ? this.b : this.a, home = who.end === e ? who.s * RUNWAY : (1 - who.s) * RUNWAY; if (home > reachBat - 0.12) { const tb = t + 0.14; this.brk = { t: tb, end: e }; this.say("stumps", { at: [0, 0.6, e ? STUMPS : -STUMPS], man: m }); const still = home - who.v * 0.14 > reachBat && (who.end === e ? who.s : who.s) * RUNWAY > 1.3; if (still) { who.out = true; this.running = false; this.say("out", { text: "run out", man: m }); const thrower = this.men.find((x) => x.did?.kind === "throw") ?? m; this.finish({ ...this.extra(this.runs), out: { how: "runout", who: who === this.a ? "striker" : "other", by: thrower.i } }, t + 1.6); return; } this.say("notout", { text: "home" }); } this.safe = t + 0.2; }
  }

  /* -------------------------------- running -------------------------------- */
  /** Call for a run, or one more while running. */
  call() { if (this.dead || this.result || this.t < this.hitTime()) return; this.lastCall = this.t; if (!this.running) { this.running = true; this.backing = false; this.turning = 0; this.say("run", { n: this.runs + 1 }); } else if (this.backing) this.backing = false; else this.more = true; }
  /** Send him back, or no second run. */
  cancel() { if (this.more) { this.more = false; return; } if (this.running && this.a.s < 0.5) this.backing = true; }
  private hitTime() { return this.roll ? this.t0 + 0.12 : 1e9; }
  /** Seconds until both are home if they go on (0 while standing: a whole run). */
  runTime(k = 1) { const v = Math.min(this.top(this.a), this.top(this.b)), way = RUNWAY * (1 - Math.min(this.a.s, this.b.s)) - reachBat; return legs(way, v) - (this.running ? Math.min(0.72, this.a.v / 9.6) : 0) + (k - 1) * (legs(RUNWAY - reachBat, v) + 0.32); }
  private top(r: Runner) { return 6.55 + (r.p.power - 0.5) * -0.3 + ((r.i * 3) % 4) * 0.12; }
  /** First second the ball can be back at the stumps. */
  back(): number { const p = this.plan; if (this.flying) return this.flying.t1; if (this.holder) return this.nextThrow ? this.nextThrow + 0.1 + Math.min(dist(this.holder.x, this.holder.z, 0, STUMPS), dist(this.holder.x, this.holder.z, 0, -STUMPS)) / 27 : this.t; if (p) { const b = p.ball, d = Math.min(dist(b[0], b[2], 0, STUMPS), dist(b[0], b[2], 0, -STUMPS)); return p.at + (p.kind === "dive" ? 1.45 : 0.66) + 0.1 + d / 28; } return this.roll && this.roll.over >= 0 ? 1e9 : this.t + 6; }
  private run(dt: number) {
    if (!this.roll || this.result && !this.running) { for (const r of [this.a, this.b]) r.v *= 0.9; return; } const go = this.t > this.hitTime();
    /* Judging a run: the computer always, for the player only when he left it to his partner. */
    if (go && this.auto && !this.result) { const over = this.roll.over >= 0 && !this.plan, sure = 0.62 - this.push * 0.34, flat = this.roll.six; if (!this.running && !this.holderHome() && this.t - this.lastCall > 0.2) { if (over ? !flat && this.t < this.hitTime() + 0.6 && this.runs === 0 : this.t + this.runTime() + sure < this.back()) this.call(); } else if (this.running && !this.more && !over && this.a.s > 0.55 && this.t + this.runTime(2) + sure < this.back()) this.more = true; }
    if (!this.running) { this.a.v = this.b.v = 0; return; } if (this.turning > 0) { this.turning -= dt; return; }
    let all = true; for (const r of [this.a, this.b]) { const v = this.top(r), dir = this.backing ? -1 : 1; r.v = Math.min(v, r.v + 4.8 * dt); r.s += (dir * r.v * dt) / RUNWAY; const lim = 1 - reachBat / RUNWAY * 0.4; if (this.backing ? r.s <= 0 : r.s >= lim) { r.s = this.backing ? 0 : lim; } else all = false; }
    if (all) { if (this.backing) { this.backing = false; this.running = false; this.a.s = this.b.s = 0; return; } this.runs++; for (const r of [this.a, this.b]) { r.s = 1 - r.s > 0.2 ? 0 : 1 - r.s; r.end = (1 - r.end) as 0 | 1; } if (this.more && !this.result) { this.more = false; this.turning = 0.22; for (const r of [this.a, this.b]) r.v = 0; this.say("run", { n: this.runs + 1 }); } else { this.running = false; for (const r of [this.a, this.b]) r.s = 0; } }
  }
  private holderHome() { return !!this.holder && !this.nextThrow; }
  private stop() { this.dead = true; this.running = false; this.more = false; this.a.v = this.b.v = 0; this.holder ??= null; this.say("dead"); }

  /* -------------------------------- legs of the fielders -------------------------------- */
  private move(dt: number) {
    for (const m of this.men) {
      const j = m.job; if (m.role === "bowler" && this.t < this.free) continue; let tx = m.x, tz = m.z, by = 0; if (j && this.t < j.at + (j.kind === "chase" ? 0.5 : 0)) { [tx, tz] = j.spot; by = j.at - this.t - (j.kind === "stop" || j.kind === "catch" ? 0.06 : 0); } const dx = tx - m.x, dz = tz - m.z, d = Math.hypot(dx, dz); if (d < 0.05 || !j) { m.v = Math.max(0, m.v - 9 * dt); if (m.v > 0.4 && !this.holderIs(m)) { m.x += Math.sin(m.yaw) * m.v * dt; m.z += Math.cos(m.yaw) * m.v * dt; } else if (!this.holderIs(m) && this.t > 0) { const b = this.ballAt(), want = Math.atan2(b[0] - m.x, b[2] - m.z); m.yaw += wrap(want - m.yaw) * Math.min(1, dt * 4); } continue; }
      if (this.t < j.from + (m.role === "field" ? 0.16 : 0.08)) continue; const need = by > 0.04 ? d / by : 7.4, v = Math.min(7.6, Math.max(need, d > 3 ? 2.6 : 0.8)), acc = 6.5 * dt; m.v = m.v < v ? Math.min(v, m.v + Math.max(acc, need > 6.5 ? 9 * dt : 0)) : Math.max(v, m.v - 11 * dt); const go = Math.min(d, m.v * dt); m.x += (dx / d) * go; m.z += (dz / d) * go; const want = Math.atan2(dx, dz); m.yaw += wrap(want - m.yaw) * Math.min(1, dt * 11);
    }
  }
  private holderIs(m: Man) { return this.holder === m; }
}

/* ------------------------------------------------ minds ------------------------------------------------ */
export interface Situation { /** 0 careful, 1 all-out attack. */ push: number; /** Share of the innings gone. */ phase: number; balls: number; /** 0 to 1: how long the innings is meant to last. Batters take more care in long matches. */ calm?: number }
/** What a captain tells a bowler, and how well he does it. */
export function planBall(p: Player, w: World, left: boolean, striker: Player, s: Situation, last?: Pitched): Pitched {
  const r = w.r, h = left ? -1 : 1, k = r(), quick = !spins(p.how), sk = (p.bowl - 40) / 55, lv = [0.62, 0.82, 1, 1.12][w.level]!; let kind: Kind, len: number, line: number;
  if (quick) { const death = s.phase > 0.78 || s.push > 0.8; kind = k < 0.34 ? "seam" : k < 0.56 ? "out" : k < 0.70 ? "in" : k < 0.84 ? "cutter" : "slower"; if (s.phase < 0.25 && k > 0.70) kind = k < 0.85 ? "out" : "seam"; const q = r(); len = death ? (q < 0.42 ? 1.5 : q < 0.62 ? 9.6 : q < 0.8 ? 6.4 : 3.6) : q < 0.62 ? 6.8 : q < 0.76 ? 8.6 : q < 0.86 ? 10.6 : q < 0.94 ? 4.2 : 1.7; line = kind === "in" ? 0.24 : kind === "out" ? 0.06 : death ? (r() < 0.6 ? 0.30 : 0.02) : 0.17; } else { kind = k < 0.60 ? "stock" : k < 0.74 ? "straight" : k < 0.88 ? "other" : "top"; const q = r(); len = q < 0.68 ? 4.3 : q < 0.84 ? 3.2 : 5.6; line = (p.how === "off") !== p.leftArm ? (left ? -0.02 : 0.26) : left ? 0.26 : 0.02; }
  if (last && last.kind === kind && r() < 0.3) kind = quick ? "seam" : "stock"; void striker;
  const wildL = (0.95 - 0.52 * sk) / lv, wildX = (0.20 - 0.10 * sk) / lv; return { how: p.how, leftArm: p.leftArm, kind, speed: pace(p, kind, r), line: h * (line + gauss(r) * wildX), length: Math.max(0.2, len + gauss(r) * wildL * (quick ? 1 : 0.7)), from: hand(p), toLeft: left };
}
/** The player bowls: `err` is how far from the perfect moment he let go (seconds, minus = early); `aim`: across, metres before the stumps. */
export function release(p: Player, kind: Kind, aim: { x: number; l: number }, err: number, level: number, left: boolean, r: Rnd): Pitched {
  const e = Math.min(1, Math.abs(err) / 0.32), sk = (p.bowl - 40) / 55, wild = (0.95 - sk * 0.35) * (0.10 + e * 0.75) * (0.8 + level * 0.14), quick = !spins(p.how);
  return { how: p.how, leftArm: p.leftArm, kind, speed: pace(p, kind, r) * (err < 0 ? 1 - Math.min(0.10, e * 0.10) : 1), line: aim.x + gauss(r) * wild * 0.26, length: Math.max(0.1, aim.l + gauss(r) * wild * (quick ? 1.1 : 0.7)), from: hand(p), toLeft: left, guile: Math.max(0, 1 - Math.abs(err) / 0.13) };
}
/** Metres a player's stroke is off the middle of the blade although the moment was right: the higher the level, the more. */
export const blur = (level: number, skill: number, r: Rnd) => gauss(r) * (0.013 + 0.006 * level + 0.012 * (1 - skill));
/** How hard a ball is to play, 0 to about 1. */
export function trouble(b: Read, p: Path, d: Pitched): number { const len = d.how === "fast" || d.how === "medium" ? (b.length < 2 ? 0.75 : b.length > 5.4 && b.length < 7.8 ? 0.62 : b.length > 9.8 ? 0.55 : 0.18) : b.length > 3.4 && b.length < 5.0 ? 0.55 : 0.22, line = Math.abs(b.off) < 0.24 ? 0.25 : b.off < -0.3 ? -0.05 : 0.05, mv = Math.min(0.3, Math.abs(p.turned) * 0.04 + Math.abs(p.swung) * 0.5), tr = d.kind === "slower" || d.kind === "other" ? 0.12 : 0; return Math.max(0, len + line + mv + tr + (p.speed > 38 ? (p.speed - 38) * 0.03 : 0)); }
/** The computer bats: decides from what it sees, and errs like its rating. */
export function batAI(l: Live, d: Pitched, s: Situation): { at: number; go: () => void } {
  const w = l.w, r = w.r, b = l.read, p = l.a.p, hard = trouble(b, l.path, d) + (d.guile === undefined ? 0 : d.guile * 0.62 - 0.12), skill = p.bat / 100, lv = [0.72, 0.95, 1.18, 1.38][w.level]! * (1 + (s.calm ?? 0) * [0.26, 0.20, 0.08, 0][w.level]!), push = Math.max(0, Math.min(1, s.push + gauss(r) * 0.10)), [c, tol] = natural(b), straight = Math.abs(b.off) < 0.22, when = Math.max(0.05, b.t - 0.30);
  const sig = (0.0245 + 0.034 * (1 - skill) + 0.021 * hard + 0.011 * push) / Math.sqrt(lv), late = gauss(r) * sig + (d.kind === "slower" ? -0.014 : 0), off = gauss(r) * (0.018 + 0.022 * (1 - skill) + 0.020 * hard) / Math.sqrt(lv);
  if (b.off > 0.85 || b.off < -0.55 || b.y > 1.95) return { at: when, go: () => { if (push > 0.75 && b.off < 1.05 && b.y < 1.9 && r() < 0.5) l.play(null, false, off * 1.4, late * 1.4); } };
  if (!straight && b.off > 0.32 && push < 0.35 && r() < 0.38) return { at: when, go: () => undefined };
  if (hard > 0.76 && r() > push * 1.15 + 0.2) return { at: when, go: () => l.defend(late, off) };
  const gap = (loft: boolean) => l.gap(c + gauss(r) * tol * 0.25, tol, loft), power = p.power * 0.5 + skill * 0.5, chance = Math.max(0, push * 1.05 - 0.18 - hard * 0.35 + (power - 0.6) * 0.5 + (b.length > 9 || (b.length > 2.2 && b.length < 5.2) ? 0.18 : 0)) * Math.min(1, push * 2.1 + 0.05), loft = r() < chance; return { at: when, go: () => l.play(gap(loft) + gauss(r) * 7, loft, off, late, r() < 0.36 + push * 0.45 ? 0.88 + r() * 0.12 : 0.34 + r() * 0.42) };
}
export const calmFor = (overs: number): number => (overs >= 50 ? 1 : overs >= 20 ? 0.55 : overs >= 10 ? 0.25 : 0);
/** How bold to be: overs left, wickets in hand, runs wanted. */
export function boldness(o: { overs: number; balls: number; wickets: number; need?: { runs: number; balls: number; rate: number } | null }): number { const phase = o.balls / (o.overs * 6), base = o.overs >= 50 ? 0.30 : o.overs >= 20 ? 0.41 : o.overs >= 10 ? 0.48 : 0.54; let p = base + (phase > 0.8 ? 0.28 : phase > 0.65 ? 0.12 : 0) - Math.max(0, o.wickets - 4 - phase * 4) * 0.05; if (o.need) p = o.need.rate <= 0 ? 0.1 : 0.10 + (o.need.rate - 4.5) * 0.075 - (o.wickets > 7 ? 0.08 : 0); return Math.max(0.03, Math.min(1, p)); }
/** The field a captain would set. */
export function captain(how: Player["how"], phase: number, push: number, inPower: boolean, wickets: number): keyof typeof FIELDS { if (inPower) return push < 0.7 ? "attack" : "ring"; if (spins(how)) return push > 0.7 || phase > 0.75 ? "spread" : "spin"; return phase > 0.75 || push > 0.72 ? "spread" : wickets < 3 && push < 0.3 ? "ring" : "even"; }
export { HALF, R };
