/**
 * Decides, from the real time between two pictures, when they must get cheaper and when they may get better again.
 * It knows nothing about graphics, so that it can be tested with pretend devices (tests/unit/pace.test.ts).
 */
export interface Room { /** Resolution now; 1 is full. */ scale: number; /** The lowest that still looks good on this level. */ min: number; /** A cheaper level may be chosen. */ lower: boolean }
/** A new resolution, a cheaper level, or back to where it all began. */
export type Step = number | "lower" | "back" | null;

/** Blocky, but it moves: for devices that don't manage twelve pictures a second any other way. */
export const FLOOR = 0.4;
const SIXTY = 1000 / 60, THIRTY = 1000 / 30;

export class Pace {
  private took: number[] = []; private sum = 0; private skip = 0; private skipMs = 0; private good = 0;
  /** The lowest resolution that was too much, the last one that was fine, and how long to wait before trying the former again. */ private failed = 2; private fine = 0; private patience = 45;
  private beat = SIXTY; private flat = true; private locked = false;

  /** For a level the player has just chosen. */
  reset() { this.settle(); this.good = 0; this.failed = 2; this.fine = 0; this.patience = 45; this.beat = SIXTY; this.flat = true; this.locked = false; }
  /** The first pictures after a change don't count: shaders compile, buffers are made anew. */
  settle() { this.took.length = 0; this.sum = 0; this.skip = 8; this.skipMs = 600; }

  next(ms: number, r: Room): Step {
    if (ms > 2500) { this.settle(); return null; } /* the tab was away */
    if (this.skip > 0 && this.skipMs > 0) { this.skip--; this.skipMs -= ms; return null; }
    this.took.push(ms); this.sum += ms; const n = this.took.length;
    if (n < 40 && (this.sum < 1200 || n < 5)) return null; /* a slow device is not asked to wait for forty pictures */
    /* The slowest tenth are hiccups, not the pace. */
    this.took.sort((a, b) => a - b); const keep = n - Math.ceil(n / 10); let avg = 0; for (let i = 0; i < keep; i++) avg += this.took[i]! / keep;
    const pace = avg / this.beat, far = this.took[n >> 1]! / this.beat > 3.6; this.took.length = 0; this.sum = 0;
    if (avg < THIRTY - 2 || avg > THIRTY + 2) this.flat = false;
    if (pace > 1.29) {
      const fine = this.fine < r.scale - 0.01 ? this.fine : 0; this.good = this.fine = 0; if (r.scale > this.failed - 0.03) this.patience = Math.min(900, this.patience * 2); this.failed = Math.min(this.failed, r.scale);
      if (far && r.lower) return this.change("lower");
      if (r.scale > r.min + 0.01) return this.change(far ? r.min : Math.max(r.min, fine || r.scale - (pace > 1.92 ? 0.2 : 0.1)));
      if (r.lower) return this.change("lower");
      if (avg > 80 && r.scale > FLOOR + 0.01) return this.change(FLOOR);
      /* Thirty a second whatever was tried: it's the screen (battery saver), not the graphics. */
      if (this.flat && !this.locked) { this.locked = true; this.beat = THIRTY; return this.change("back"); }
      return null;
    }
    /* Better again, in small steps. A resolution that was too much before gets another chance later, after every failure later still. */
    this.fine = r.scale; if (pace > 1.045) return null;
    this.good++; if (r.scale > this.failed - 0.03 && this.good >= 8) this.failed = 2;
    if (r.scale < 1) { const up = Math.min(1, r.scale + 0.08); if (this.good >= (up > this.failed - 0.03 ? this.patience : 8)) { this.good = 0; return this.change(up); } }
    return null;
  }
  private change(s: Step) { this.settle(); if (typeof s === "string") { this.failed = 2; this.fine = 0; this.patience = 45; } return s; }
}
