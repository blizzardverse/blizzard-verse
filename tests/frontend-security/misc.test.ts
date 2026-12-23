import { describe, expect, it } from "vitest";
import { serializeJsonLd } from "@/lib/security/json-ld";
import { maskValue, maskSecret } from "@/components/ui/sensitive";
import { frameAllow, frameSandbox } from "@/components/ui/third-party-frame";
import { FRAME_ALLOW, sandboxFor } from "@/components/site/player";
import { assertSameOriginPath } from "@/lib/client/api";

describe("serializeJsonLd", () => {
  it("escapes <, >, &, U+2028 and U+2029 as \\u escapes and stays valid JSON", () => {
    const data = { name: "</script><script>alert(1)</script>", amp: "a&b", ls: "x\u2028y\u2029z", c: "<!--" };
    const out = serializeJsonLd(data);
    expect(out).not.toMatch(/[<>&\u2028\u2029]/);
    expect(out).toContain("\\u003c/script\\u003e");
    expect(out).toContain("\\u0026");
    expect(out).toContain("\\u2028");
    expect(JSON.parse(out)).toEqual(data);
    expect(serializeJsonLd(undefined)).toBe("null");
  });
});

describe("sensitive display helpers", () => {
  it("masks emails and ids, never revealing secret length", () => {
    expect(maskValue("alice@example.com", { kind: "email" })).toBe("al\u2026@example.com");
    expect(maskValue("0123456789abcdef")).toBe("012345\u2026");
    expect(maskValue("abc")).toBe("abc");
    expect(maskSecret()).toHaveLength(12);
  });
});

describe("frames", () => {
  it("never combines allow-scripts + allow-same-origin for same-origin or unknown frames", () => {
    expect(frameSandbox("https://site.test/x", ["allow-scripts", "allow-same-origin"], "https://site.test")).toBe("allow-scripts");
    expect(frameSandbox("https://w.example/x", ["allow-scripts", "allow-same-origin"], null)).toBe("allow-scripts");
    expect(frameSandbox("https://w.example/x", ["allow-scripts", "allow-same-origin"], "https://site.test")).toBe("allow-same-origin allow-scripts");
    expect(frameSandbox("https://w.example/x", [], "https://site.test")).toBe("allow-scripts");
    expect(frameAllow(["fullscreen"])).toBe("fullscreen 'src'");
    expect(frameAllow([])).toBe("");
  });

  it("game frames: minimal sandbox and permissions delegated only to the frame origin", () => {
    expect(sandboxFor("package", "https://games.cdn.test/p/index.html", "https://site.test")).toBe("allow-scripts allow-pointer-lock");
    expect(sandboxFor("embed", "https://site.test/x", "https://site.test")).not.toContain("allow-same-origin");
    expect(sandboxFor("embed", "https://other.test/x", "https://site.test")).toContain("allow-same-origin");
    expect(sandboxFor("built-in", "/play/metro-dash/index.html", "https://site.test")).toBeUndefined(); // our own code, under PLAY_CSP
    expect(FRAME_ALLOW).toBe("fullscreen 'src'; gamepad 'src'; autoplay 'src'");
  });
});

describe("apiFetch path guard", () => {
  it("only accepts site-relative paths", () => {
    expect(() => assertSameOriginPath("/api/v1/x")).not.toThrow();
    for (const p of ["https://evil.example/api", "//evil.example/api", "/\\evil.example", "api/x", "/x\ny"]) expect(() => assertSameOriginPath(p)).toThrow(TypeError);
  });
});
