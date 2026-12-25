import { describe, expect, it } from "vitest";
import { FLOOR, Pace, type Step } from "../../games/engine/pace";

/**
 * Pretend devices for the part of the engine that keeps games smooth. `cost` says how long a picture takes there
 * for a level of quality (2 high, 1 medium, 0 low) and a resolution; `hz` is what the screen allows.
 */
interface Device { cost(tier: number, scale: number): number; hz?: number; from?: number; auto?: boolean; /** Extra time for the n-th picture. */ extra?(n: number, time: number): number }
const MIN = [0.6, 0.65, 0.7];

function play(d: Device, seconds: number) {
  const pace = new Pace(), beat = 1000 / (d.hz ?? 60), first = d.from ?? 2, log: { at: number; step: Step; tier: number; scale: number }[] = [];
  let tier = first, scale = 1, time = 0, downs = 0, n = 0, ms = beat;
  while (time < seconds * 1000) {
    const raw = d.cost(tier, scale) + (d.extra?.(n, time) ?? 0); ms = Math.max(1, Math.ceil(raw / beat - 1e-6)) * beat; time += ms; n++;
    const step = pace.next(ms, { scale, min: MIN[tier]!, lower: (d.auto ?? true) && tier > 0 && downs < 2 });
    if (step === null) continue;
    if (step === "lower") { tier--; downs++; scale = 1; } else if (step === "back") { tier = first; downs = 0; scale = 1; } else scale = step;
    log.push({ at: time / 1000, step, tier, scale });
  }
  return { tier, scale, ms, log };
}

describe("keeping games smooth", () => {
  it("leaves a fast device alone", () => {
    expect(play({ cost: () => 9 }, 120).log).toEqual([]);
    expect(play({ cost: () => 5, hz: 120 }, 120).log).toEqual([]);
  });

  it("helps the slowest devices too, and within seconds", () => {
    // Four hundred milliseconds a picture on Low: such devices used to be taken for a tab in the background.
    const r = play({ from: 0, cost: (_, s) => 60 + 340 * s * s }, 20);
    expect(r.scale).toBe(FLOOR);
    expect(r.log[0]!.at).toBeLessThan(4);
    expect(r.log.at(-1)!.at).toBeLessThan(9);
  });

  it("goes to a cheaper level at once when a level is far too much", () => {
    const r = play({ cost: (t, s) => [6, 45, 130][t]! * (0.3 + 0.7 * s * s) }, 30);
    expect(r.tier).toBe(0);
    expect(r.log.filter((x) => x.step === "lower").at(-1)!.at).toBeLessThan(9);
    expect(r.ms).toBeLessThan(17);
  });

  it("trims the resolution before it gives up a level", () => {
    const r = play({ cost: (_, s) => 4 + 17 * s * s }, 30);
    expect(r.tier).toBe(2);
    expect(r.scale).toBeLessThan(1);
    expect(r.ms).toBeLessThan(17);
  });

  it("does not mind single hiccups or a tab that was away", () => {
    expect(play({ cost: () => 9, extra: (n) => (n % 120 === 60 ? 700 : 0) }, 90).log).toEqual([]);
    expect(play({ cost: () => 9, extra: (n) => (n === 200 ? 600_000 : 0) }, 700).log).toEqual([]);
  });

  it("gives the good graphics back when the screen itself runs at thirty, as in battery saver", () => {
    const r = play({ cost: () => 8, hz: 30 }, 120);
    expect(r.tier).toBe(2);
    expect(r.scale).toBe(1);
    expect(r.log.filter((x) => x.step === "back")).toHaveLength(1);
    expect(r.log.at(-1)!.at).toBeLessThan(25);
  });

  it("recovers after a busy moment", () => {
    const r = play({ cost: (_, s) => 9 * s * s, extra: (_, time) => (time > 5000 && time < 9000 ? 30 : 0) }, 120);
    expect(r.log.length).toBeGreaterThan(1);
    expect(r.scale).toBe(1);
  });

  it("does not swing up and down on a device at its limit", () => {
    const r = play({ from: 0, cost: (_, s) => 5 + 14 * s * s }, 180);
    expect(r.log.length).toBeLessThan(16);
  });

  it("respects a level the player has chosen", () => {
    const r = play({ auto: false, cost: (_, s) => 20 + 60 * s * s }, 60);
    expect(r.tier).toBe(2);
    expect(r.scale).toBeLessThanOrEqual(0.7);
  });
});
