import { clamp } from "./util";
export type Dir = "left" | "right" | "up" | "down";
/**
 * One input layer for touch, mouse, keyboard and gamepad. Swipes fire as soon as the finger has
 * moved far enough (not on release), so lane changes feel instant on phones.
 */
export class Input {
  keys = new Set<string>(); down = false; x = 0; y = 0; px = 0; py = 0; /** pointer in -1..1 */ nx = 0; ny = 0; dx = 0; dy = 0; touch = false; enabled = false;
  private h: Record<string, ((a?: any) => void)[]> = {}; private sx = 0; private sy = 0; private st = 0; private fired = false; private id = -1; private pad: Record<number, boolean> = {}; swipeMin = 22;
  constructor(private el: HTMLElement) {
    el.addEventListener("pointerdown", (e) => { if (e.button === 2) { this.pos(e); this.emit("second", e); return; } if (this.id !== -1 && e.pointerId !== this.id) { this.emit("second", e); return; } this.id = e.pointerId; try { el.setPointerCapture(e.pointerId); } catch { /* synthetic events have no capture */ } this.touch = e.pointerType !== "mouse"; this.down = true; this.pos(e); this.dx = this.dy = 0; this.sx = this.x; this.sy = this.y; this.st = performance.now(); this.fired = false; this.emit("press", e); });
    el.addEventListener("pointermove", (e) => { if (this.id !== -1 && e.pointerId !== this.id) return; const ox = this.x, oy = this.y; this.pos(e); if (this.down) { this.dx += this.x - ox; this.dy += this.y - oy; this.emit("drag", { dx: this.x - ox, dy: this.y - oy }); const mx = this.x - this.sx, my = this.y - this.sy; if (!this.fired && Math.max(Math.abs(mx), Math.abs(my)) > this.swipeMin) { this.fired = true; this.dir(Math.abs(mx) > Math.abs(my) ? (mx > 0 ? "right" : "left") : my > 0 ? "down" : "up"); } } else this.emit("hover"); });
    const up = (e: PointerEvent) => { if (e.pointerId !== this.id) return; this.pos(e); const tap = !this.fired && performance.now() - this.st < 320; this.down = false; this.id = -1; this.emit("release", e); if (tap) this.emit("tap", e); };
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up); el.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("keydown", (e) => { if (e.ctrlKey || e.metaKey || e.altKey) return; const k = e.code; if (/^(Arrow|Space|Tab)/.test(k)) e.preventDefault(); if (e.repeat) { this.emit("repeat", k); return; } this.keys.add(k); this.emit("key", k); const d: Record<string, Dir> = { ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down" }; if (d[k]) this.dir(d[k]!); if (k === "Space" || k === "Enter") this.emit("action"); });
    window.addEventListener("keyup", (e) => { this.keys.delete(e.code); this.emit("keyup", e.code); }); window.addEventListener("blur", () => { this.keys.clear(); this.down = false; this.id = -1; });
  }
  private pos(e: PointerEvent) { const r = this.el.getBoundingClientRect(); this.x = e.clientX - r.left; this.y = e.clientY - r.top; this.nx = (this.x / r.width) * 2 - 1; this.ny = -((this.y / r.height) * 2 - 1); }
  /** Lets one held gesture chain several swipes (left, then up, without lifting). */
  rearm() { this.sx = this.x; this.sy = this.y; this.fired = false; }
  private dir(d: Dir) { this.emit("dir", d); this.emit(d); this.rearm(); this.fired = false; }
  on(t: string, f: (a?: any) => void) { (this.h[t] ??= []).push(f); return this; }
  emit(t: string, a?: any) { const sys = t === "key" || t === "sys"; if (!this.enabled && !sys) return; for (const f of this.h[t] ?? []) f(a); }
  /** -1..1 from keys, or gamepad stick. */
  axis() { const k = this.keys; let v = (k.has("ArrowRight") || k.has("KeyD") ? 1 : 0) - (k.has("ArrowLeft") || k.has("KeyA") ? 1 : 0); return clamp(v + this.stick(0), -1, 1); }
  axisY() { const k = this.keys; const v = (k.has("ArrowUp") || k.has("KeyW") ? 1 : 0) - (k.has("ArrowDown") || k.has("KeyS") ? 1 : 0); return clamp(v - this.stick(1), -1, 1); }
  private stick(i: number) { const g = this.gp(); const v = g?.axes[i] ?? 0; return Math.abs(v) > 0.18 ? v : 0; }
  private gp() { try { return navigator.getGamepads?.().find((g) => g && g.connected) ?? null; } catch { return null; } }
  poll() { const g = this.gp(); if (!g) return; const map: Record<number, string> = { 0: "action", 9: "pausekey", 12: "up", 13: "down", 14: "left", 15: "right" }; for (const i in map) { const p = !!g.buttons[+i]?.pressed; if (p && !this.pad[+i]) { const n = map[+i]!; if (n === "action" || n === "pausekey") { this.emit(n); if (n === "action") this.emit("tap"); this.emit("sys", n); } else this.dir(n as Dir); } this.pad[+i] = p; } }
}
