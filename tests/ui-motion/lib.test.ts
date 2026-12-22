import { describe, expect, it } from "vitest";
import {
  countDuration,
  countValue,
  easeOutCubic,
  flakeCount,
  magnetOffset,
  pickLevel,
  seeded,
  shouldDraw,
  SNOW_SPRITES,
  SNOW_WEIGHTS,
  sparkVectors,
  springAtRest,
  springStep,
  spriteCells,
  staggerDelay,
} from "@/components/motion/lib";

describe("count-up", () => {
  it("eases from start to an exact end value", () => {
    expect(countValue(0, 12_345, 0, 1000)).toBe(0);
    expect(countValue(0, 12_345, 1000, 1000)).toBe(12_345);
    expect(countValue(0, 12_345, 5000, 1000)).toBe(12_345);
    const mid = countValue(0, 100, 500, 1000);
    expect(mid).toBeGreaterThan(50); // ease-out: past halfway at half time
    expect(mid).toBeLessThan(100);
  });
  it("is monotonic", () => {
    let prev = -1;
    for (let t = 0; t <= 1000; t += 16) {
      const v = countValue(0, 9999, t, 1000);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
  it("skips tiny numbers and caps long ones", () => {
    expect(countDuration(7)).toBe(0);
    expect(countDuration(500)).toBeGreaterThanOrEqual(900);
    expect(countDuration(10 ** 12)).toBeLessThanOrEqual(1400);
  });
  it("easeOutCubic is clamped", () => {
    expect(easeOutCubic(-1)).toBe(0);
    expect(easeOutCubic(2)).toBe(1);
  });
});

describe("magnet + spring", () => {
  it("pulls toward the pointer, capped", () => {
    expect(magnetOffset(70, 0, 60, 24, 28, 7, 6)).toEqual({ x: 6, y: 0 });
    expect(magnetOffset(14, -7, 60, 24, 28, 7, 6)).toEqual({ x: 2, y: -1 });
  });
  it("lets go outside the padding", () => {
    expect(magnetOffset(200, 0, 60, 24, 28, 7, 6)).toEqual({ x: 0, y: 0 });
  });
  it("settles at the target", () => {
    let s = { x: 0, v: 0 };
    for (let i = 0; i < 240 && !springAtRest(s, 6); i++) s = springStep(s, 6, 1 / 60);
    expect(springAtRest(s, 6)).toBe(true);
  });
  it("never explodes on a long frame", () => {
    const s = springStep({ x: 0, v: 0 }, 6, 5);
    expect(Math.abs(s.x)).toBeLessThan(10);
  });
});

describe("sparks", () => {
  it("is deterministic and bounded", () => {
    expect(sparkVectors(8, 26, 3)).toEqual(sparkVectors(8, 26, 3));
    expect(sparkVectors(100, 26).length).toBe(16);
    for (const v of sparkVectors(8, 26)) expect(v.reach).toBeLessThanOrEqual(26 * 1.15 + 1e-9);
  });
});

describe("snow", () => {
  it("seeded PRNG is repeatable and in [0,1)", () => {
    const a = seeded(42);
    const b = seeded(42);
    for (let i = 0; i < 100; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
  it("level weights sum to 1 and pickLevel covers all levels", () => {
    expect(SNOW_WEIGHTS.reduce((s, w) => s + w, 0)).toBeCloseTo(1, 6);
    expect(pickLevel(0)).toBe(0);
    expect(pickLevel(0.999)).toBe(SNOW_WEIGHTS.length - 1);
  });
  it("sprites are square, odd-sized and centred", () => {
    for (const rows of SNOW_SPRITES) {
      expect(rows.every((r) => r.length === rows.length)).toBe(true);
      expect(rows.length % 2).toBe(1);
      const cells = spriteCells(rows);
      expect(cells.some((c) => c.x === 0 && c.y === 0 && c.a === 1)).toBe(true);
    }
  });
  it("flake count is sparse and capped", () => {
    expect(flakeCount(1280, 600, 0.9)).toBe(69);
    expect(flakeCount(5000, 3000, 5)).toBe(140);
  });
  it("frame limiter holds 24 fps", () => {
    expect(shouldDraw(1000 / 60, 0, 24)).toBe(false);
    expect(shouldDraw(1000 / 24, 0, 24)).toBe(true);
  });
});

describe("stagger", () => {
  it("caps the wait", () => {
    expect(staggerDelay(0)).toBe(0);
    expect(staggerDelay(3)).toBe(135);
    expect(staggerDelay(50)).toBe(staggerDelay(7));
  });
});
