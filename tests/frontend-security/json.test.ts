import { describe, expect, it } from "vitest";
import { createDict, safeJsonParse, safeMerge, SafeJsonError, stripDangerousKeys, tryJsonParse, jsonNestingDepth } from "@/lib/security/json";

const polluted = () => Reflect.get({}, "polluted");

describe("safeJsonParse", () => {
  it('drops __proto__ so {"__proto__":{"polluted":1}} cannot pollute', () => {
    const v = safeJsonParse('{"__proto__":{"polluted":1},"a":{"__proto__":{"polluted":2}},"ok":true}') as Record<string, unknown>;
    expect(Object.keys(v)).toEqual(["a", "ok"]);
    expect(Object.prototype.hasOwnProperty.call(v, "__proto__")).toBe(false);
    // merging the parsed value anywhere afterwards still can't reach Object.prototype
    const target: Record<string, unknown> = {};
    for (const k of Object.keys(v)) target[k] = v[k];
    expect(polluted()).toBeUndefined();
    expect(Object.getPrototypeOf(v)).toBe(Object.prototype);
  });

  it("drops constructor/prototype keys at any depth", () => {
    const v = safeJsonParse('{"x":[{"constructor":{"prototype":{"polluted":1}}}],"prototype":1}');
    expect(v).toEqual({ x: [{}] });
  });

  it("enforces size and depth caps before parsing", () => {
    expect(() => safeJsonParse("x".repeat(20), { maxBytes: 10 })).toThrow(SafeJsonError);
    expect(() => safeJsonParse('"' + "é".repeat(6) + '"', { maxBytes: 10 })).toThrow(/exceeds/);
    const deep = "[".repeat(100) + "]".repeat(100);
    expect(() => safeJsonParse(deep, { maxDepth: 32 })).toThrow(/nesting/);
    expect(safeJsonParse("[[1]]", { maxDepth: 2 })).toEqual([[1]]);
    // brackets inside strings don't count
    expect(jsonNestingDepth('{"a":"[[[[[[[["}')).toBe(1);
    expect(jsonNestingDepth('{"a":"\\"[[["}')).toBe(1);
  });

  it("throws SafeJsonError on malformed input; tryJsonParse returns undefined", () => {
    expect(() => safeJsonParse("{nope")).toThrow(SafeJsonError);
    expect(tryJsonParse("{nope")).toBeUndefined();
    expect(tryJsonParse(null)).toBeUndefined();
    expect(tryJsonParse("null")).toBeNull();
  });

  it("can return null-prototype dictionaries", () => {
    const v = safeJsonParse('{"toString":"x","a":{"b":1}}', { nullPrototype: true }) as Record<string, unknown>;
    expect(Object.getPrototypeOf(v)).toBeNull();
    expect(Object.getPrototypeOf(v.a)).toBeNull();
    expect(v.toString).toBe("x");
  });
});

describe("safeMerge", () => {
  it("never copies prototype keys and doesn't mutate inputs", () => {
    const base = { a: { x: 1 }, list: [1] };
    const evil = JSON.parse('{"__proto__":{"polluted":1},"a":{"__proto__":{"polluted":1},"y":2},"constructor":{"prototype":{"polluted":1}}}') as Record<string, unknown>;
    const out = safeMerge(base, evil, { list: [2, 3] });
    expect(out).toEqual({ a: { x: 1, y: 2 }, list: [2, 3] });
    expect(base).toEqual({ a: { x: 1 }, list: [1] });
    expect(polluted()).toBeUndefined();
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
  });
});

describe("stripDangerousKeys / createDict", () => {
  it("sanitizes already-materialized values (postMessage payloads)", () => {
    const v = JSON.parse('{"__proto__":{"polluted":1},"n":Infinity}'.replace("Infinity", "1e999")) as unknown;
    expect(stripDangerousKeys(v)).toEqual({ n: null });
    expect(stripDangerousKeys({ f: () => 1, s: "x" })).toEqual({ s: "x" });
  });
  it("null-prototype dicts treat __proto__ as a plain key", () => {
    const d = createDict<number>();
    d["__proto__"] = 1;
    expect(polluted()).toBeUndefined();
    expect(Object.keys(d)).toEqual(["__proto__"]);
    expect("toString" in d).toBe(false);
  });
});
