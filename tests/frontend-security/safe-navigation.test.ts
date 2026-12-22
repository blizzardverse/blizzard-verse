import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyHref, hostAllowed, safeHref, safeNavigate, safeOtpauthUri, safeRedirectPath } from "@/lib/security/safe-navigation";

const BAD = [
  "javascript:alert(1)",
  "JaVaScRiPt:alert(1)",
  " javascript:alert(1)",
  "java\tscript:alert(1)",
  "java\nscript:alert(1)",
  "\u0000javascript:alert(1)",
  "data:text/html,<script>alert(1)</script>",
  "data:image/png;base64,AAAA",
  "vbscript:msgbox(1)",
  "file:///etc/passwd",
  "blob:https://x/1",
  "//evil.example",
  "/\\evil.example",
  "\\\\evil.example",
  "/\\/evil.example",
  "\\/evil.example",
  "https:evil.example",
  "http://example.com",
  "https://user:pw@example.com/",
  "https://example.com/a\u2028b",
  "/path\u202ewith-bidi",
  "relative/path",
  "?q=1",
  "",
  "x".repeat(3000),
];

describe("safeHref", () => {
  it.each(BAD)("rejects %j", (v) => {
    expect(safeHref(v)).toBeNull();
  });

  it("accepts internal paths, fragments and https", () => {
    expect(safeHref("/games/frost-2048?x=1#play")).toBe("/games/frost-2048?x=1#play");
    expect(safeHref("#top")).toBe("#top");
    expect(safeHref("https://example.com/a b")).toBeNull(); // whitespace inside
    expect(safeHref("https://Example.com/a")).toBe("https://example.com/a");
    expect(safeHref("mailto:hi@example.com")).toBeNull();
    expect(safeHref("mailto:hi@example.com", { allowMailto: true })).toBe("mailto:hi@example.com");
  });

  it("restricts external hosts when an allowlist is given and normalizes same-origin URLs", () => {
    expect(safeHref("https://evil.example/", { externalHosts: ["good.example"] })).toBeNull();
    expect(safeHref("https://cdn.good.example/x", { externalHosts: ["*.good.example"] })).toBe("https://cdn.good.example/x");
    expect(safeHref("https://good.example.evil.com/", { externalHosts: ["*.good.example"] })).toBeNull();
    expect(classifyHref("https://site.test/games?x=1", { currentOrigin: "https://site.test", externalHosts: [] })).toEqual({ kind: "internal", href: "/games?x=1" });
    expect(hostAllowed("a.b.example", ["*.example"])).toBe(true);
    expect(hostAllowed("example", ["*.example"])).toBe(false);
  });

  it("safeRedirectPath allows only same-site, non-API paths", () => {
    expect(safeRedirectPath("/admin/games")).toBe("/admin/games");
    expect(safeRedirectPath("//evil.example", "/x")).toBe("/x");
    expect(safeRedirectPath("/api/auth/logout", "/x")).toBe("/x");
    expect(safeRedirectPath("https://evil.example", "/x")).toBe("/x");
    expect(safeRedirectPath(undefined, "/x")).toBe("/x");
  });
});

describe("safeNavigate", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses the router for internal paths and blocks unsafe/external targets", () => {
    const push = vi.fn();
    expect(safeNavigate("/search?q=a", { router: { push } })).toBe(true);
    expect(push).toHaveBeenCalledWith("/search?q=a");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(safeNavigate("javascript:alert(1)", { router: { push } })).toBe(false);
    expect(safeNavigate("https://evil.example/", { router: { push } })).toBe(false); // external needs an allowlist
    expect(push).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("assigns location only for allowlisted external hosts", () => {
    const assign = vi.fn();
    vi.stubGlobal("window", { location: { origin: "https://site.test", assign, replace: vi.fn() } });
    expect(safeNavigate("https://pay.example/x", { externalHosts: ["pay.example"] })).toBe(true);
    expect(assign).toHaveBeenCalledWith("https://pay.example/x");
  });
});

describe("safeOtpauthUri", () => {
  it("accepts only totp/hotp provisioning URIs with a secret", () => {
    expect(safeOtpauthUri("otpauth://totp/BV:alice?secret=ABC&issuer=BV")).toBe("otpauth://totp/BV:alice?secret=ABC&issuer=BV");
    expect(safeOtpauthUri("otpauth://evil/x?secret=A")).toBeNull();
    expect(safeOtpauthUri("otpauth://totp/x")).toBeNull();
    expect(safeOtpauthUri("javascript:alert(1)")).toBeNull();
  });
});
