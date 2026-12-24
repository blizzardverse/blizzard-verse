import { describe, expect, it } from "vitest";
import { createBridgeGuard, expectedOriginFor, parseGameMessage, targetOriginFor } from "@/lib/client/bridge";

const frame = { id: "frame" };
const other = { id: "other" };
const ready = { bv: 1, type: "ready", payload: {} };

describe("origin policy", () => {
  it('expects "null" for opaque sandboxed frames and the URL origin otherwise', () => {
    expect(expectedOriginFor("https://games.cdn.test/p/1/index.html", "allow-scripts allow-pointer-lock")).toBe("null");
    expect(expectedOriginFor("https://embed.example/x", "allow-scripts allow-pointer-lock allow-same-origin")).toBe("https://embed.example");
    expect(expectedOriginFor("not a url", "allow-scripts allow-same-origin")).toBeNull();
  });
  it('sends "*" only to opaque frames, the exact origin to embeds, nothing to invalid URLs', () => {
    expect(targetOriginFor("https://games.cdn.test/x", "allow-scripts")).toBe("*");
    expect(targetOriginFor("https://embed.example/x", "allow-scripts allow-same-origin")).toBe("https://embed.example");
    expect(targetOriginFor("::", "allow-scripts allow-same-origin")).toBeNull();
  });
});

describe("createBridgeGuard", () => {
  it("requires the current frame window as source AND the expected origin", () => {
    const g = createBridgeGuard({ getSource: () => frame, expectedOrigin: "null" });
    expect(g.accept({ source: frame, origin: "null", data: ready })).toMatchObject({ type: "ready" });
    expect(g.accept({ source: other, origin: "null", data: ready })).toBeNull();
    expect(g.accept({ source: frame, origin: "https://evil.example", data: ready })).toBeNull();
    expect(g.accept({ source: null, origin: "null", data: ready })).toBeNull();
    const e = createBridgeGuard({ getSource: () => frame, expectedOrigin: "https://embed.example" });
    expect(e.accept({ source: frame, origin: "null", data: ready })).toBeNull();
    expect(e.accept({ source: frame, origin: "https://embed.example", data: ready })).not.toBeNull();
  });

  it("ignores everything after dispose (unmount) and when the frame is gone", () => {
    let src: unknown = frame;
    const g = createBridgeGuard({ getSource: () => src, expectedOrigin: "null" });
    src = null;
    expect(g.accept({ source: frame, origin: "null", data: ready })).toBeNull();
    src = frame;
    g.dispose();
    expect(g.accept({ source: frame, origin: "null", data: ready })).toBeNull();
  });

  it("rate-limits inbound messages per second", () => {
    const g = createBridgeGuard({ getSource: () => frame, expectedOrigin: "null", maxPerSecond: 5 });
    let ok = 0;
    for (let i = 0; i < 50; i++) if (g.accept({ source: frame, origin: "null", data: ready }, 1000)) ok++;
    expect(ok).toBe(5);
    expect(g.dropped).toBe(45);
    expect(g.accept({ source: frame, origin: "null", data: ready }, 2000)).not.toBeNull();
  });

  it("caps total message size", () => {
    const g = createBridgeGuard({ getSource: () => frame, expectedOrigin: "null", maxMessageBytes: 100 });
    expect(g.accept({ source: frame, origin: "null", data: { bv: 1, type: "event", payload: { name: "x", pad: "y".repeat(200) } } })).toBeNull();
  });
});

describe("payload hardening", () => {
  it("strips prototype keys from saves and stats; caps saves at 32 KB", () => {
    const evil = JSON.parse('{"bv":1,"type":"save","payload":{"data":{"__proto__":{"polluted":1},"level":3}}}') as unknown;
    expect(parseGameMessage(evil)).toEqual({ type: "save", data: { level: 3 } });
    const over = parseGameMessage({ bv: 1, type: "save", payload: { data: "x".repeat(32 * 1024) } });
    expect(over).toBeNull();
    const go = JSON.parse('{"bv":1,"type":"gameover","payload":{"score":5,"stats":{"constructor":{"prototype":{"x":1}},"moves":3}}}') as unknown;
    expect(parseGameMessage(go)).toMatchObject({ stats: { moves: 3 } });
    expect(Reflect.get({}, "polluted")).toBeUndefined();
  });
  it("takes loading news and the F key only in their exact form", () => {
    const parse = (type: string, payload?: unknown) => parseGameMessage({ bv: 1, type, ...(payload === undefined ? {} : { payload }) });
    expect(parse("progress", { value: 0.5 })).toEqual({ type: "progress", value: 0.5 });
    for (const value of [-0.1, 1.1, Number.NaN, "1", null]) expect(parse("progress", { value })).toBeNull();
    expect(parse("failed", { why: "files" })).toEqual({ type: "failed", why: "files" });
    for (const why of ["<b>", "", undefined, 1]) expect(parse("failed", { why })).toBeNull();
    expect(parse("fullscreen")).toEqual({ type: "fullscreen" });
    expect(parse("fullscreen", { on: false, url: "https://x.test" })).toEqual({ type: "fullscreen", on: false });
    expect(parse("fullscreen", { on: "yes" })).toBeNull();
    expect(parse("leave", { url: "https://x.test" })).toEqual({ type: "leave" });
  });

  it("caps event names and achievement ids", () => {
    expect(parseGameMessage({ bv: 1, type: "event", payload: { name: "n".repeat(65) } })).toBeNull();
    expect(parseGameMessage({ bv: 1, type: "achievement", payload: { id: "<img>" } })).toBeNull();
  });
});
