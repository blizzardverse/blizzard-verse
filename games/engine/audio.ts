import { asset } from "./kit";
import { grab } from "./net";
import sfx from "./sfx.json";
import { Rng, clamp } from "./util";

type Sfx = keyof typeof sfx;
interface Track { bpm: number; swing?: number; root: number; prog: [number, number[]][]; kick: string; snare: string; hat: string; bass: string; bassWave?: OscillatorType; arp: string; arpWave?: "bell" | "pluck" | "saw"; pad: number; cut: number; tom?: string; oct?: number; gain?: number }
/** Every soundtrack is a short pattern played live by the synth below, so there is no audio to download. */
const TRACKS: Record<string, Track> = {
  run: { bpm: 122, root: 57, prog: [[0, [0, 3, 7, 10]], [-4, [0, 4, 7, 11]], [3, [0, 4, 7, 14]], [-2, [0, 4, 7, 9]]], kick: "x...x...x...x...", snare: "....x.......x..x", hat: "..x...x...x...xx", bass: "x..x..x.x..x..x.", bassWave: "sawtooth", arp: "0.2.1.3.2.1.0.2.", arpWave: "pluck", pad: 0.5, cut: 900 },
  jungle: { bpm: 108, root: 50, prog: [[0, [0, 3, 7, 10]], [0, [0, 3, 7, 14]], [5, [0, 4, 7, 9]], [-2, [0, 4, 7, 11]]], kick: "x.....x...x.....", snare: "............x...", tom: "..x..x..x..x.x..", hat: "x.xxx.xxx.xxx.xx", bass: "x.....x.....x.x.", bassWave: "triangle", arp: "0..2..1..3..2.1.", arpWave: "bell", pad: 0.35, cut: 700 },
  chill: { bpm: 82, swing: 0.14, root: 48, prog: [[0, [0, 4, 7, 11, 14]], [4, [0, 3, 7, 10, 14]], [-3, [0, 3, 7, 10, 14]], [5, [0, 4, 7, 11, 16]]], kick: "x.......x..x....", snare: "....x.......x...", hat: "..x...x...x...x.", bass: "x.......x.......", bassWave: "sine", arp: "0...2...3...1...", arpWave: "bell", pad: 0.8, cut: 1100, gain: 0.85 },
  synth: { bpm: 104, root: 45, prog: [[0, [0, 3, 7, 12]], [-4, [0, 4, 7, 12]], [3, [0, 4, 7, 12]], [-2, [0, 4, 7, 12]]], kick: "x...x...x...x...", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x.", bass: "x.x.x.x.x.x.x.x.", bassWave: "sawtooth", arp: "0123210301232103", arpWave: "saw", pad: 0.7, cut: 1200 },
  space: { bpm: 128, root: 52, prog: [[0, [0, 3, 7, 10]], [3, [0, 4, 7, 11]], [-2, [0, 4, 7, 14]], [-4, [0, 4, 7, 11]]], kick: "x..x..x.x..x..x.", snare: "....x.......x...", hat: "..x...x...x...x.", bass: "x.xx.x.xx.xx.x.x", bassWave: "square", arp: "0.3.1.2.3.0.2.1.", arpWave: "saw", pad: 0.6, cut: 800 },
  tense: { bpm: 66, root: 38, prog: [[0, [0, 3, 7, 14]], [0, [0, 3, 8, 14]], [-2, [0, 4, 7, 13]], [1, [0, 4, 7, 11]]], kick: "x.x.............", snare: "................", hat: "................", bass: "x...............", bassWave: "sine", arp: "3.......1.......", arpWave: "bell", pad: 1, cut: 420, oct: 12, gain: 0.9 },
  street: { bpm: 94, swing: 0.2, root: 53, prog: [[0, [0, 3, 7, 10, 14]], [5, [0, 3, 7, 10]], [-2, [0, 4, 7, 10]], [3, [0, 4, 7, 11]]], kick: "x..x...x..x.....", snare: "....x.......x..x", hat: "x.x.x.xxx.x.x.x.", bass: "x..x...x..x...x.", bassWave: "triangle", arp: "0.....2...1.....", arpWave: "pluck", pad: 0.55, cut: 1000 },
  cute: { bpm: 114, swing: 0.08, root: 60, prog: [[0, [0, 4, 7, 9]], [-3, [0, 3, 7, 10]], [5, [0, 4, 7, 9]], [7, [0, 4, 7, 10]]], kick: "x.......x.......", snare: "....x.......x...", hat: "..x...x...x...x.", bass: "x...x...x...x.x.", bassWave: "triangle", arp: "0.21.3.20.12.3.1", arpWave: "pluck", pad: 0.3, cut: 1300, gain: 0.9 },
};
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export class Sound {
  ctx: AudioContext | null = null; muted = false; musicOn = true; private out!: GainNode; private fx!: GainNode; private mus!: GainNode; private echo!: DelayNode; private buf: AudioBuffer | null = null; private noise!: AudioBuffer; private last = new Map<string, number>();
  private track: Track | null = null; private name = ""; private step = 0; private at = 0; private timer = 0; private level = 0.6; private playing = false; private loops = new Map<string, { g: GainNode; stop: () => void; set?: (v: number) => void }>();
  /** Browsers only allow sound after a tap or key press; safe to call many times. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === "suspended") void this.ctx.resume(); return; }
    const C = window.AudioContext ?? (window as any).webkitAudioContext; if (!C) return;
    try { this.ctx = new C({ latencyHint: "interactive" }); } catch { return; } const c = this.ctx!;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.connect(c.destination); this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.9; this.out.connect(comp); this.fx = c.createGain(); this.fx.gain.value = 0.85; this.fx.connect(this.out); this.mus = c.createGain(); this.mus.gain.value = 0; this.mus.connect(this.out);
    this.echo = c.createDelay(1); this.echo.delayTime.value = 0.28; const fb = c.createGain(); fb.gain.value = 0.32; const lp = c.createBiquadFilter(); lp.frequency.value = 2200; this.echo.connect(lp).connect(fb).connect(this.echo); const wet = c.createGain(); wet.gain.value = 0.35; lp.connect(wet).connect(this.mus);
    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    void grab(asset("sfx.mp3")).then((b) => c.decodeAudioData(b)).then((b) => { this.buf = b; }).catch(() => undefined); if (this.playing) this.start();
  }
  /** Where a game connects sounds of its own. */ get bus(): AudioNode { return this.fx; }
  mute(m: boolean) { this.muted = m; if (this.ctx) this.out.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.03); }
  suspend() { if (this.ctx?.state === "running") void this.ctx.suspend(); } resume() { if (this.ctx?.state === "suspended") void this.ctx.resume(); }
  play(n: Sfx, o: { vol?: number; rate?: number; gap?: number; vary?: number; pan?: number } = {}) {
    const c = this.ctx; if (!c || !this.buf || this.muted) return; const t = c.currentTime, l = this.last.get(n) ?? 0; if (t - l < (o.gap ?? 0.03)) return; this.last.set(n, t);
    const [s, d] = sfx[n] as [number, number], b = c.createBufferSource(), g = c.createGain(); b.buffer = this.buf; b.playbackRate.value = (o.rate ?? 1) * (1 + (Math.random() - 0.5) * (o.vary ?? 0.06)); g.gain.value = o.vol ?? 0.6; let node: AudioNode = b.connect(g); if (o.pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = clamp(o.pan, -1, 1); node = node.connect(p); } node.connect(this.fx); b.start(t, s, d);
  }
  /** Pitched chime for pickups; call with a rising index for a satisfying streak. */
  chime(i = 0, vol = 0.22) { const c = this.ctx; if (!c || this.muted) return; const t = c.currentTime, sc = [0, 2, 4, 7, 9], f = hz(76 + sc[i % 5]! + 12 * Math.min(2, Math.floor(i / 5))); for (const [m, v, d] of [[1, 1, 0.22], [2.01, 0.35, 0.12]] as const) { const o = c.createOscillator(), g = c.createGain(); o.type = "sine"; o.frequency.value = f * m; g.gain.setValueAtTime(vol * v, t); g.gain.exponentialRampToValueAtTime(0.0008, t + d); o.connect(g).connect(this.fx); o.start(t); o.stop(t + d + 0.02); } }
  /** Filtered noise sweep: whooshes, wind, sprays, crowd swells. */
  whoosh(o: { from?: number; to?: number; dur?: number; vol?: number; q?: number } = {}) { const c = this.ctx; if (!c || this.muted) return; const t = c.currentTime, d = o.dur ?? 0.25, b = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); b.buffer = this.noise; b.loop = true; f.type = "bandpass"; f.Q.value = o.q ?? 1.1; f.frequency.setValueAtTime(o.from ?? 500, t); f.frequency.exponentialRampToValueAtTime(o.to ?? 1900, t + d); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(o.vol ?? 0.25, t + d * 0.35); g.gain.exponentialRampToValueAtTime(0.0008, t + d); b.connect(f).connect(g).connect(this.fx); b.start(t, Math.random() * 0.5); b.stop(t + d + 0.02); }
  boom(vol = 0.7, dur = 0.7) { const c = this.ctx; if (!c || this.muted) return; const t = c.currentTime, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(32, t + dur * 0.7); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(this.fx); o.start(t); o.stop(t + dur); this.whoosh({ from: 1500, to: 120, dur, vol: vol * 0.55, q: 0.5 }); }
  tone(f0: number, f1: number, dur = 0.12, vol = 0.2, type: OscillatorType = "triangle") { const c = this.ctx; if (!c || this.muted) return; const t = c.currentTime, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); o.connect(g).connect(this.fx); o.start(t); o.stop(t + dur + 0.02); }
  /** Continuous sounds (engine, wind, sled). `set(0..1)` changes pitch and loudness smoothly. */
  loop(id: string, kind: "engine" | "wind" | "slide", vol = 0.15) {
    const c = this.ctx; if (!c) return null; const had = this.loops.get(id); if (had) return had; const g = c.createGain(); g.gain.value = 0; g.connect(this.fx); const kill: (() => void)[] = []; let set: (v: number) => void;
    if (kind === "engine") { const a = c.createOscillator(), b = c.createOscillator(), f = c.createBiquadFilter(); a.type = "sawtooth"; b.type = "square"; f.type = "lowpass"; f.frequency.value = 500; a.connect(f); b.connect(f); f.connect(g); a.start(); b.start(); kill.push(() => { a.stop(); b.stop(); }); set = (v) => { const t = c.currentTime; a.frequency.setTargetAtTime(48 + v * 120, t, 0.08); b.frequency.setTargetAtTime(24.4 + v * 61, t, 0.08); f.frequency.setTargetAtTime(280 + v * 1100, t, 0.1); g.gain.setTargetAtTime(vol * (0.45 + v * 0.55), t, 0.1); }; }
    else { const b = c.createBufferSource(), f = c.createBiquadFilter(); b.buffer = this.noise; b.loop = true; f.type = kind === "wind" ? "bandpass" : "highpass"; f.Q.value = 0.7; b.connect(f).connect(g); b.start(); kill.push(() => b.stop()); set = (v) => { const t = c.currentTime; f.frequency.setTargetAtTime(kind === "wind" ? 260 + v * 900 : 1400 + v * 2200, t, 0.12); g.gain.setTargetAtTime(vol * v, t, 0.12); }; }
    const l = { g, set, stop: () => { g.gain.setTargetAtTime(0, c.currentTime, 0.08); setTimeout(() => { for (const k of kill) try { k(); } catch { /* already stopped */ } g.disconnect(); }, 500); this.loops.delete(id); } }; this.loops.set(id, l); return l;
  }
  stopLoops() { for (const l of [...this.loops.values()]) l.stop(); }

  music(name: string) { if (this.name === name && this.playing) return; this.name = name; this.track = TRACKS[name] ?? null; this.playing = true; if (this.ctx) this.start(); }
  setMusic(on: boolean) { this.musicOn = on; if (this.ctx) this.mus.gain.setTargetAtTime(on ? 0.34 * (this.track?.gain ?? 1) : 0, this.ctx.currentTime, 0.2); }
  /** 0 = just pads, 1 = everything. Games raise it as the run speeds up. */
  intensity(v: number) { this.level = clamp(v); }
  stopMusic() { this.playing = false; clearInterval(this.timer); if (this.ctx) this.mus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25); }
  private start() { const c = this.ctx!; clearInterval(this.timer); this.step = 0; this.at = c.currentTime + 0.08; this.setMusic(this.musicOn); if (this.track) this.echo.delayTime.value = (60 / this.track.bpm) * 0.75; this.timer = window.setInterval(() => this.pump(), 60); }
  private pump() { const c = this.ctx, k = this.track; if (!c || !k || c.state !== "running" || !this.musicOn || this.muted) { if (c) this.at = Math.max(this.at, c.currentTime + 0.05); return; } const s16 = 60 / k.bpm / 4; if (this.at < c.currentTime - 0.3) this.at = c.currentTime + 0.05; while (this.at < c.currentTime + 0.18) { this.tick(k, this.step, this.at + (this.step % 2 ? s16 * (k.swing ?? 0) : 0), s16); this.at += s16; this.step++; } }
  private v(t: number, dur: number, vol: number, dest: AudioNode, a = 0.004) { const g = this.ctx!.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + a); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); g.connect(dest); return g; }
  private osc(type: OscillatorType, f: number, t: number, dur: number, to: AudioNode, det = 0) { const o = this.ctx!.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det; o.connect(to); o.start(t); o.stop(t + dur + 0.03); return o; }
  private nz(t: number, dur: number, vol: number, freq: number, type: BiquadFilterType, q = 0.8) { const c = this.ctx!, b = c.createBufferSource(), f = c.createBiquadFilter(); b.buffer = this.noise; f.type = type; f.frequency.value = freq; f.Q.value = q; b.connect(f).connect(this.v(t, dur, vol, this.mus, 0.001)); b.start(t, Math.random() * 0.8, dur + 0.05); }
  private tick(k: Track, n: number, t: number, s16: number) {
    const i = n % 16, bar = Math.floor(n / 16), [rt, ch] = k.prog[bar % k.prog.length]!, c = this.ctx!, L = this.level, root = k.root + rt;
    if (i === 0) for (const [j, x] of ch.entries()) { const d = s16 * 16, g = c.createGain(), f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.setValueAtTime(k.cut * 0.6, t); f.frequency.linearRampToValueAtTime(k.cut * (0.9 + L * 0.7), t + d * 0.5); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.055 * k.pad, t + d * 0.25); g.gain.linearRampToValueAtTime(0.0001, t + d * 1.08); f.connect(g).connect(this.mus); this.osc("sawtooth", hz(root + 12 + x), t, d * 1.08, f, -7 + j); this.osc("triangle", hz(root + 12 + x), t, d * 1.08, f, 6 - j); }
    if (k.kick[i] === "x" && L > 0.12) { const g = this.v(t, 0.22, 0.62, this.mus, 0.001), o = this.osc("sine", 125, t, 0.24, g); o.frequency.exponentialRampToValueAtTime(44, t + 0.12); }
    if (k.snare[i] === "x" && L > 0.35) { this.nz(t, 0.14, 0.2, 1900, "bandpass", 0.7); this.osc("triangle", 190, t, 0.08, this.v(t, 0.08, 0.14, this.mus, 0.001)); }
    if (k.hat[i] === "x" && L > 0.25) this.nz(t, i % 4 === 2 ? 0.07 : 0.035, 0.07, 7800, "highpass");
    if (k.tom?.[i] === "x" && L > 0.3) { const g = this.v(t, 0.2, 0.26, this.mus, 0.001), f = i % 3 ? 150 : 105, o = this.osc("sine", f * 1.4, t, 0.2, g); o.frequency.exponentialRampToValueAtTime(f, t + 0.09); }
    if (k.bass[i] === "x" && L > 0.18) { const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.setValueAtTime(260 + L * 620, t); f.frequency.exponentialRampToValueAtTime(130, t + s16 * 1.8); f.connect(this.v(t, s16 * 1.8, 0.24, this.mus)); this.osc(k.bassWave ?? "triangle", hz(root - 12 + (k.oct ?? 0)), t, s16 * 1.8, f); }
    const a = k.arp[i]; if (a && a !== "." && L > 0.05) { const deg = ch[+a % ch.length]!, m = root + 24 + deg + ((bar >> 1) % 2 && i > 7 ? 12 : 0), r = new Rng(n * 31).next(); if (r < 0.45 + L * 0.55) { if (k.arpWave === "bell") { const g = this.v(t, 0.9, 0.085, this.mus, 0.002); g.connect(this.echo); this.osc("sine", hz(m), t, 0.9, g); this.osc("sine", hz(m) * 2.76, t, 0.25, this.v(t, 0.25, 0.022, this.mus, 0.001)); } else { const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.setValueAtTime(k.arpWave === "saw" ? 1500 : 2600, t); f.frequency.exponentialRampToValueAtTime(350, t + 0.2); const g = this.v(t, 0.24, k.arpWave === "saw" ? 0.055 : 0.1, this.mus, 0.002); g.connect(this.echo); f.connect(g); this.osc(k.arpWave === "saw" ? "sawtooth" : "triangle", hz(m), t, 0.24, f); } } }
  }
}
