import { describe, expect, it } from "vitest";
import { isContinuedRun } from "@/server/services/scores/submit";

describe("isContinuedRun", () => {
  it("detects the SDK v2 continued marker", () => {
    expect(isContinuedRun({ continued: 1 })).toBe(true);
    expect(isContinuedRun({ continued: true })).toBe(true);
  });
  it("ignores absent, falsy or malformed markers", () => {
    for (const v of [undefined, null, 5, "x", {}, { continued: 0 }, { continued: "1" }, { continued: false }]) expect(isContinuedRun(v)).toBe(false);
  });
  it("is not fooled by prototype keys", () => {
    expect(isContinuedRun(JSON.parse('{"__proto__":{"continued":1}}'))).toBe(false);
  });
});
