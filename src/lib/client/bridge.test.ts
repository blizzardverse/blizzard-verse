import { describe, expect, it } from "vitest";
import { hostMessage, parseAspectRatio, parseGameMessage } from "./bridge";

describe("parseGameMessage", () => {
  it("rejects non-protocol data", () => {
    for (const v of [null, "ready", 42, [], { type: "ready" }, { bv: 2, type: "ready" }, { bv: 1 }, { bv: 1, type: "ready", payload: [] }, { bv: 1, type: "unknown" }]) {
      expect(parseGameMessage(v)).toBeNull();
    }
  });

  it("parses ready capabilities strictly as booleans", () => {
    expect(parseGameMessage({ bv: 1, type: "ready", payload: { restart: true, mute: "yes", save: 1 } })).toEqual({
      type: "ready",
      caps: { restart: true, mute: false, save: false },
    });
    expect(parseGameMessage({ bv: 1, type: "ready" })).toEqual({ type: "ready", caps: { restart: false, mute: false, save: false } });
  });

  it("validates scores", () => {
    expect(parseGameMessage({ bv: 1, type: "score", payload: { score: 12.7 } })).toEqual({ type: "score", score: 12 });
    expect(parseGameMessage({ bv: 1, type: "score", payload: { score: -1 } })).toBeNull();
    expect(parseGameMessage({ bv: 1, type: "score", payload: { score: Infinity } })).toBeNull();
    expect(parseGameMessage({ bv: 1, type: "score", payload: { score: "100" } })).toBeNull();
  });

  it("validates gameover payloads and bounds stats/replay size", () => {
    expect(parseGameMessage({ bv: 1, type: "gameover", payload: { score: 2048, durationMs: 60000, stats: { moves: 300 }, replay: null } })).toEqual({
      type: "gameover",
      score: 2048,
      durationMs: 60000,
      stats: { moves: 300 },
      replay: null,
    });
    expect(parseGameMessage({ bv: 1, type: "gameover", payload: { score: 1, stats: { big: "x".repeat(9000) } } })).toBeNull();
    expect(parseGameMessage({ bv: 1, type: "gameover", payload: { score: 1, replay: [1, 2] } })).toBeNull();
    expect(parseGameMessage({ bv: 1, type: "gameover", payload: { score: 1, durationMs: -5 } })).toBeNull();
  });

  it("rejects saves over 32KB and requires data", () => {
    expect(parseGameMessage({ bv: 1, type: "save", payload: { data: { a: 1 } } })).toEqual({ type: "save", data: { a: 1 } });
    expect(parseGameMessage({ bv: 1, type: "save", payload: {} })).toBeNull();
    expect(parseGameMessage({ bv: 1, type: "save", payload: { data: "x".repeat(33 * 1024) } })).toBeNull();
  });

  it("validates achievement ids", () => {
    expect(parseGameMessage({ bv: 1, type: "achievement", payload: { id: "first-win" } })).toEqual({ type: "achievement", id: "first-win" });
    expect(parseGameMessage({ bv: 1, type: "achievement", payload: { id: "../../x" } })).toBeNull();
    expect(parseGameMessage({ bv: 1, type: "achievement", payload: { id: "a".repeat(65) } })).toBeNull();
  });

  it("rejects objects with exotic prototypes", () => {
    class Evil {
      bv = 1;
      type = "ready";
    }
    expect(parseGameMessage(new Evil())).toBeNull();
  });
});

describe("helpers", () => {
  it("builds host messages", () => {
    expect(hostMessage("mute", { muted: true })).toEqual({ bv: 1, type: "mute", payload: { muted: true } });
  });
  it("parses aspect ratios with a 16:9 fallback", () => {
    expect(parseAspectRatio("9:16")).toEqual({ w: 9, h: 16 });
    expect(parseAspectRatio("wide")).toEqual({ w: 16, h: 9 });
    expect(parseAspectRatio("0:5")).toEqual({ w: 16, h: 9 });
  });
});
