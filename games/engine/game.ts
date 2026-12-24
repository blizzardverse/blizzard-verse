import * as THREE from "three";
import { Sound } from "./audio";
import { Gfx, type Tier, type World } from "./gfx";
import { Particles, loadFx } from "./fx";
import { Input } from "./input";
import { NoFile, within } from "./net";
import { BV, host, type Quality } from "./sdk";
import { Shell, type IconName } from "./shell";
import { Rng, clamp, ease } from "./util";
import "./shell.css";

export interface GameDef {
  slug: string; /** Menu title; wrap a word in <em> to accent it. */ title: string; accent: string; ink?: string; bg: string; panel?: string; music: string; fov?: number; coins?: boolean; unit?: string; bestLabel?: string;
  touch: [IconName | string, string][]; keys: [IconName | string, string][]; particles?: number; /** Rewarded continue, offered once per run. */ revive?: { name: string; label: string; button?: string }; overTitle?: string;
  /** 3-2-1 when returning from pause (action games). */ countdown?: boolean; /** false: the game explains its controls itself. */ coach?: boolean; build(g: Game): Promise<Impl> | Impl;
}
export interface Impl { /** New run. */ reset(): void; update(dt: number): void; /** Behind the menu and game-over panels. */ idle?(dt: number): void; /** Autopilot, used by the attract mode, previews and tests. */ auto?(dt: number): void; revive?(): void; start?(): void; /** Back from a pause. */ resume?(): void; state?(): Record<string, unknown>; resize?(): void; tier?(t: Tier): void; hooks?: Record<string, (...a: any[]) => unknown> }
interface Save { best: number; coins: number; runs: number; music: boolean; data: Record<string, any> }
type Phase = "load" | "menu" | "play" | "pause" | "break" | "over";
const Q = new URLSearchParams(location.search);
const CALM = matchMedia("(prefers-reduced-motion: reduce)").matches;

export class Game {
  gfx: Gfx; scene: THREE.Scene; camera: THREE.PerspectiveCamera; input: Input; audio = new Sound(); ui: Shell; fx!: Particles; rng = new Rng(); phase: Phase = "load"; time = 0; score = 0; coins = 0; slow = 1; save: Save = { best: 0, coins: 0, runs: 0, music: true, data: {} };
  private impl!: Impl; private tweens: { t: number; d: number; f: (k: number) => void; e: (k: number) => number; r: () => void; always: boolean }[] = []; private shk = 0; private shkT = 0; private off = new THREE.Vector3(); private last = 0; private jobs = 0; private done = 0; private revived = false; private ended = false; private lastSent = -1; private adPaused = false; private autoOn = false; private manual = Q.has("manual"); private runs = 0; private started = 0; private resuming = false; view = new THREE.Vector2(1, 1);
  constructor(public def: GameDef) {
    const cv = document.createElement("canvas"); cv.id = "c"; cv.tabIndex = 0; document.body.append(cv); this.canvas = cv; this.gfx = new Gfx(cv, def.fov); this.scene = this.gfx.scene; this.camera = this.gfx.camera; this.input = new Input(cv);
    this.ui = new Shell({ title: def.title, accent: def.accent, ink: def.ink, bg: def.bg, panel: def.panel, touch: def.touch, keys: def.keys, coins: def.coins });
  }
  /** Wraps an asset promise so the loading bar moves. */
  load<T>(p: Promise<T>): Promise<T> { this.jobs++; return p.then((v) => { this.done++; this.loaded(0.2 + (0.5 * this.done) / this.jobs); return v; }); }
  private part = 0;
  /** Moves the loading bar, here and on the page. */
  private loaded(v: number) { if (v <= this.part) return; this.part = v; this.ui.progress(v); BV.progress(v); }
  get playing() { return this.phase === "play"; }
  private get still() { return this.phase === "pause" || this.phase === "break"; }
  get tier() { return this.gfx.tier; }
  get density() { return this.gfx.cfg.density; }

  async boot() {
    const g = this, cb = this.ui.cb, paint = () => within(new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0))), 160, undefined); (window as any).__bvStarted?.(); g.loaded(0.12); await paint();
    BV.on("init", () => { g.restore(); if (host.autostart && g.phase === "menu" && !g.runs) void g.launch(); }); BV.on("mute", () => { g.audio.mute(host.muted); g.panel(); }); BV.on("quality", () => void g.quality(host.quality, false)); BV.on("restart", () => { if (g.phase !== "load") g.start(); }); BV.on("pause", () => g.pause()); BV.on("resume", () => { if (g.phase === "pause") void g.resume(); });
    BV.on("adpause", () => { g.adPaused = true; g.audio.suspend(); }); BV.on("adresume", () => { g.adPaused = false; g.audio.resume(); g.last = performance.now(); });
    BV.ready(); if (BV.embedded) await new Promise<void>((r) => { if (host.ready) return r(); const t = setTimeout(r, 700); BV.on("init", () => { clearTimeout(t); r(); }); });
    const q = Q.get("q") as Quality | null; await g.gfx.setQuality(q ?? host.quality); await g.load(loadFx()); g.fx = new Particles(g.def.particles ?? 420); g.scene.add(g.fx.mesh); g.fx.scale = g.gfx.cfg.particles;
    const fit = () => { const w = window.innerWidth, h = window.innerHeight; g.view.set(w, h); g.gfx.resize(w, h); g.impl?.resize?.(); }; fit(); window.addEventListener("resize", fit); g.fit = fit;
    g.impl = await g.def.build(g); g.loaded(0.78); await paint(); g.gfx.onTier.push((t) => { g.fx.scale = g.gfx.cfg.particles; g.impl.tier?.(t); g.impl.resize?.(); }); g.gfx.swap(g.scene); g.impl.tier?.(g.gfx.tier); g.impl.resize?.(); g.impl.reset(); g.impl.idle?.(0); await g.gfx.warm(); g.loaded(0.95); await paint(); g.gfx.render(0);
    Object.assign(cb, { tap: () => { g.audio.unlock(); g.audio.play("tap", { vol: 0.35 }); }, start: () => g.start(), pause: () => g.pause(), resume: () => (g.phase === "pause" ? void g.resume() : undefined), restart: () => g.start(), leave: () => BV.leave(), again: () => void g.again(), menu: () => g.menu(), continue: () => void g.revive(), settings: () => { g.ui.pauseTitle("Settings", "Done"); g.panel(); g.ui.phase("pause"); g.fromMenu = true; }, quality: (v: Quality) => void g.quality(v, true), sound: () => { host.muted = !host.muted; g.audio.mute(host.muted); BV.pref({ muted: host.muted }); g.panel(); }, music: () => { g.save.music = !g.save.music; g.audio.setMusic(g.save.music); g.store(); g.panel(); }, count: () => g.audio.play("tick", { vol: 0.5 }) });
    const keep = cb.resume; cb.resume = () => { if (g.fromMenu) { g.fromMenu = false; g.ui.pauseTitle("Paused", "Resume"); g.ui.phase(g.phase); } else keep?.(); };
    g.input.on("press", () => g.audio.unlock()); g.input.on("key", (k: string) => { g.audio.unlock(); const ui = document.activeElement?.closest?.("#ui button"); if (k === "KeyF") BV.fullscreen(); else if (k === "Escape" && host.full) BV.fullscreen(false); else if (k === "Escape" || k === "KeyP") { if (g.phase === "play") g.pause(); else if (g.phase === "pause") void g.resume(); else if (g.fromMenu) cb.resume!(); } else if (k === "KeyM") cb.sound!(); else if ((k === "Space" || k === "Enter") && !ui) { if (g.phase === "menu") g.start(); else if (g.phase === "over") void g.again(); else if (g.phase === "pause") void g.resume(); } else if (k === "KeyR" && g.phase === "over") void g.again(); });
    g.input.on("sys", (n: string) => { if (n === "pausekey") g.phase === "play" ? g.pause() : void g.resume(); else if (g.phase === "menu") g.start(); else if (g.phase === "over") void g.again(); });
    document.addEventListener("visibilitychange", () => { if (document.hidden) { g.pause(); g.audio.suspend(); } else g.audio.resume(); }); window.addEventListener("blur", () => { if (!Q.has("bg")) setTimeout(() => { if (!document.hasFocus()) g.pause(); }, 260); }); // a tap on the page's own sound or graphics button gives the focus straight back
    g.ui.best(g.save.best, g.def.bestLabel); g.phase = "menu"; g.ui.phase("menu"); g.audio.music(g.def.music); g.audio.intensity(0.3); g.expose(); if (!g.manual) requestAnimationFrame((t) => { g.last = t; g.frame(t); });
    g.canvas.addEventListener("webglcontextlost", () => { g.pause(); g.lost = window.setTimeout(() => g.broken("lost"), 4000); }); g.canvas.addEventListener("webglcontextrestored", () => { clearTimeout(g.lost); void g.gfx.revived(); });
    g.loaded(1); if (host.autostart) void g.launch();
  }
  private lost = 0; private canvas!: HTMLCanvasElement;
  /** Says so instead of leaving a dead picture. The page offers another try; without a page there is a note in here. */
  broken(why: "files" | "start" | "lost") { BV.failed(why); document.body.insertAdjacentHTML("beforeend", `<div style="position:fixed;inset:0;display:grid;place-content:center;text-align:center;padding:24px;background:#101a2c;color:#fff;gap:14px;font:600 16px/1.5 system-ui"><b style="font-size:22px">${why === "lost" ? "The graphics stopped" : "This game couldn't start"}</b><span>${why === "files" ? "Its files didn't arrive. Check your connection, then reload." : "Close other tabs or games, then reload.<br>If it happens every time, turn on graphics acceleration in your browser's settings."}</span></div>`); }
  private fit = () => {}; private fromMenu = false;
  private restore() { const s = host.saved; if (s && typeof s === "object") { this.save = { best: +s.best || 0, coins: +s.coins || 0, runs: +s.runs || 0, music: s.music !== false, data: s.data && typeof s.data === "object" ? s.data : {} }; } this.audio.mute(host.muted); this.audio.musicOn = this.save.music; this.ui.best(this.save.best, this.def.bestLabel); }
  store() { BV.save(this.save); }
  private panel() { this.ui.settings(this.gfx.quality, !host.muted, this.save.music, this.gfx.tier); }
  async quality(q: Quality, tell: boolean) { if (tell) BV.pref({ quality: q }); await this.gfx.setQuality(q); this.panel(); }

  private frame = (now: number) => { requestAnimationFrame(this.frame); const raw = now - this.last; this.last = now; if (document.hidden || this.adPaused) return; if (!this.still && raw > 0) this.gfx.monitor(raw); this.tick(clamp(raw / 1000, 0, 0.05)); };
  private tick(real: number) {
    this.input.poll(); const dt = real * this.slow;
    if (this.phase === "play") { if (this.autoOn) this.impl.auto?.(dt); this.time += dt; this.impl.update(dt); this.ui.score(this.score); if (this.coins !== undefined && this.def.coins) this.ui.coins(this.coins); const s = Math.floor(this.score); if (s !== this.lastSent && this.time - this.started > 0.5) { this.started = this.time; this.lastSent = s; BV.score(s); } }
    else if (!this.still) this.impl.idle?.(dt);
    if (!this.still) { for (let i = this.tweens.length - 1; i >= 0; i--) { const w = this.tweens[i]; if (!w) continue; w.t += w.always ? real : dt; const k = clamp(w.t / w.d); w.f(w.e(k)); if (k >= 1) { this.tweens.splice(this.tweens.indexOf(w), 1); w.r(); } } this.fx.update(dt); }
    this.draw(this.still ? 0 : dt, real);
  }
  private draw(dt: number, real: number) { if (this.shkT > 0) { this.shkT -= real; const a = this.shk * clamp(this.shkT * 3); this.off.set((Math.random() - 0.5) * a, (Math.random() - 0.5) * a, (Math.random() - 0.5) * a * 0.4); this.camera.position.add(this.off); this.camera.updateMatrixWorld(); this.gfx.render(dt); this.camera.position.sub(this.off); } else this.gfx.render(dt); }

  start() { this.runs++; this.audio.unlock(); this.tweens.length = 0; this.slow = 1; this.score = 0; this.coins = 0; this.time = 0; this.started = 0; this.lastSent = -1; this.revived = false; this.ended = false; this.fromMenu = false; this.fx.clear(); this.phase = "play"; this.impl.reset(); this.input.enabled = true; this.ui.pauseTitle("Paused", "Resume"); this.ui.score(0); this.ui.phase("play"); this.audio.intensity(0.55); this.audio.play("confirm", { vol: 0.35 }); this.impl.start?.(); (document.activeElement as HTMLElement | null)?.blur?.(); }
  /** The page has already asked "Play?", so go straight in. Action games count down over the attract mode first, and the first two runs show the controls. */
  private async launch() { const fresh = this.save.runs < 2 && this.def.coach !== false; this.ui.phase("go"); if (fresh) this.ui.coach(true); if (this.def.countdown && !this.manual) await this.ui.countdown(); if (this.phase === "menu") this.start(); if (fresh) setTimeout(() => this.ui.coach(false), 4200); }
  menu() { this.runs++; this.phase = "menu"; this.input.enabled = false; this.audio.stopLoops(); this.impl.reset(); this.audio.intensity(0.3); this.ui.phase("menu"); }
  pause() { if (this.phase !== "play" || this.ended) return; this.phase = "pause"; this.input.enabled = false; if (document.pointerLockElement) document.exitPointerLock(); this.audio.stopLoops(); this.ui.pauseTitle("Paused", "Resume"); this.ui.leavable(this.ui.touch && BV.embedded && host.full); this.panel(); this.ui.phase("pause"); }
  async resume() { if (this.phase !== "pause" || this.resuming) return; this.resuming = true; this.ui.phase("play"); if (this.def.countdown && !this.manual) await this.ui.countdown(); this.resuming = false; if (this.phase !== "pause") return; if (document.hidden) { this.panel(); this.ui.phase("pause"); return; } this.phase = "play"; this.input.enabled = true; this.last = performance.now(); this.impl.resume?.(); }
  /** A real transition inside a run: level cleared, chase won. The page may show an ad here, then `go` carries on. Never leaves the run waiting. */
  async breather(name: string, go: () => void) {
    if (this.phase !== "play" || this.ended) return; const run = this.runs; this.phase = "break"; this.input.enabled = false;
    try { await BV.requestBreak(name); } catch (e) { console.error(e); }
    if (this.phase !== "break" || run !== this.runs) return; this.phase = "play"; this.input.enabled = true; this.last = performance.now(); go(); if (document.hidden) this.pause();
  }
  private async again() { if (this.phase !== "over") return; this.phase = "load"; await BV.requestBreak("replay"); this.start(); }
  /** Ends the run. `delay` lets a crash or win animation play before the panel. */
  end(o: { title?: string; stats?: [string, string][]; delay?: number; replay?: unknown; win?: boolean; extra?: Record<string, number>; noRevive?: boolean } = {}) {
    if (this.ended || this.phase !== "play") return; this.ended = true; this.input.enabled = false; if (document.pointerLockElement) document.exitPointerLock(); this.audio.stopLoops(); this.audio.intensity(0.15);
    this.after(o.delay ?? 0.9, () => {
      this.slow = 1; const s = Math.floor(this.score), isBest = s > this.save.best, r = this.def.revive; this.save.best = Math.max(this.save.best, s); this.save.coins += this.coins; this.save.runs++; this.store(); this.phase = "over";
      this.ui.over({ title: o.title ?? this.def.overTitle ?? "Run over", score: s, best: this.save.best, isBest: isBest && s > 0, stats: o.stats ?? [], canContinue: r && !o.noRevive && !this.revived && this.impl.revive && BV.canReward(r.name) ? (r.button ?? "Continue run") : null, unit: this.def.unit });
      this.ui.best(this.save.best, this.def.bestLabel); this.audio.play(isBest && s > 0 ? "best" : o.win ? "win" : "lose", { vol: 0.45, vary: 0 });
      BV.gameOver(s, { durationMs: this.time * 1000, stats: { ...(o.extra ?? {}), ...(this.revived ? { continued: 1 } : {}) }, replay: o.replay });
    }, true);
  }
  private async revive() { const r = this.def.revive; if (this.phase !== "over" || this.revived || !r) return; const res = await BV.requestReward(r.name, r.label); if (!res.granted) { this.ui.noContinue(); return; } this.revived = true; this.ended = false; this.save.coins -= this.coins; this.impl.revive!(); this.phase = "play"; this.ui.phase("play"); this.input.enabled = true; this.last = performance.now(); this.audio.intensity(0.6); }

  private moodKey = -1;
  /** Moves through a loop of skies as the run gets longer: [[0, DAY], [0.3, DUSK], [0.55, NIGHT], [0.92, DAY]]. */
  moods(d: number, period: number, list: [number, World][], ramp = 0.1) { const t = (((d % period) + period) % period) / period, q = Math.floor(t * 420); if (q === this.moodKey) return; this.moodKey = q; let i = 0; while (i < list.length - 1 && t >= list[i + 1]![0]) i++; const a = list[i]!, b = list[i + 1] ?? list[0]!, end = list[i + 1]?.[0] ?? 1, k = clamp((t - (end - ramp)) / ramp); this.gfx.blend(a[1], b[1], k * k * (3 - 2 * k)); }
  resetMood() { this.moodKey = -1; }
  shake(mag: number, dur = 0.35) { if (CALM) mag *= 0.2; this.shk = Math.max(this.shkT > 0 ? this.shk : 0, mag); this.shkT = Math.max(this.shkT, dur); }
  tween(d: number, f: (k: number) => void, e: (k: number) => number = ease.out, always = false) { return new Promise<void>((r) => { this.tweens.push({ t: 0, d: Math.max(0.0001, d), f, e, r, always }); f(e(0)); }); }
  after(d: number, f: () => void, always = false) { this.tweens.push({ t: 0, d: Math.max(0.0001, d), f: () => {}, e: ease.linear, r: f, always }); }
  buzz(ms: number | number[]) { if (this.ui.touch) try { navigator.vibrate?.(ms); } catch { /* not supported */ } }
  tagAt(text: string, v: THREE.Vector3, color?: string) { const p = this.gfx.project(v); if (p.on) this.ui.tag(text, p.x, p.y, color); }
  achieve(id: string) { const a = (this.save.data.ach ??= {}); if (a[id]) return; a[id] = 1; BV.achievement(id); }

  /** Hooks for automated play-testing and for rendering covers. Not used by the site. */
  private expose() {
    const g = this; (window as any).__THREE = THREE; (window as any).__BV_TEST__ = {
      get phase() { return g.phase; }, get score() { return Math.floor(g.score); }, get state() { return { phase: g.phase, score: Math.floor(g.score), coins: g.coins, time: g.time, tier: g.gfx.tier, ended: g.ended, ...(g.impl.state?.() ?? {}) }; }, get info() { const i = g.gfx.renderer.info; return { calls: i.render.calls, tris: i.render.triangles, geos: i.memory.geometries, tex: i.memory.textures, programs: i.programs?.length }; },
      start: () => g.start(), menu: () => g.menu(), pause: () => g.pause(), auto: (v: boolean) => { g.autoOn = v; }, seed: (n: number) => { g.rng = new Rng(n); }, tier: (t: Tier) => g.gfx.setTier(t), quality: (q: Quality) => g.quality(q, false),
      /** Advance n frames without drawing (fast), then draw once. */
      step: (n = 1, dt = 1 / 60, draw = true) => { const rd = g.gfx.render; if (n > 1) { g.gfx.render = () => { (g.gfx as any).constructor; }; for (let i = 0; i < n - 1; i++) { g.tick(dt); g.gfx.advance(dt); } g.gfx.render = rd; } if (draw) g.tick(dt); else { g.gfx.render = () => {}; g.tick(dt); g.gfx.render = rd; } },
      hide: (v = true) => { (document.getElementById("ui") as HTMLElement).style.display = v ? "none" : ""; }, fit: () => g.fit(), game: g, ...(g.impl.hooks ?? {}),
    };
  }
}
export function run(def: GameDef) {
  let g: Game | null = null; const fail = (e: unknown) => { console.error(e); const why = e instanceof NoFile ? "files" : "start"; if (g) g.broken(why); else Game.prototype.broken(why); };
  try { g = new Game(def); g.boot().catch(fail); } catch (e) { fail(e); }
}
export * from "./util"; export * from "./kit"; export * from "./fx"; export { uber, both, glow, bend, U, type World, type Tier } from "./gfx"; export { canvasTex, noiseField, normalFrom, noiseTexture } from "./tex"; export { BV, host } from "./sdk"; export { ICON } from "./shell"; export * from "./build"; export { makePip, type Pip } from "./pip"; export { makeWater, type Water } from "./water"; export { Plant, leafMat, type Leaf } from "./flora"; export { THREE };
