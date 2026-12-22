import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const lookup = vi.fn();
vi.mock("node:dns/promises", () => ({ lookup: (...args: unknown[]) => lookup(...args) }));

const {
  assertAllowedEmbedUrl,
  assertPublicHost,
  hostMatchesAllowlist,
  isPrivateAddress,
  isSafeHref,
  safeRedirectPath,
  safeServerFetch,
  UnsafeUrlError,
} = await import("@/server/security/url-safety");

describe("isPrivateAddress", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "not-an-ip"])(
    "%s is private/blocked",
    (ip) => expect(isPrivateAddress(ip)).toBe(true),
  );
  it.each(["8.8.8.8", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111"])("%s is public", (ip) => expect(isPrivateAddress(ip)).toBe(false));
});

describe("allowlist matching", () => {
  const list = ["games.example.com", "*.itch.zone"];
  it("matches exact hosts and wildcard subdomains only", () => {
    expect(hostMatchesAllowlist("games.example.com", list)).toBe(true);
    expect(hostMatchesAllowlist("GAMES.example.com.", list)).toBe(true);
    expect(hostMatchesAllowlist("html.itch.zone", list)).toBe(true);
    expect(hostMatchesAllowlist("itch.zone", list)).toBe(false);
    expect(hostMatchesAllowlist("evilitch.zone", list)).toBe(false);
    expect(hostMatchesAllowlist("games.example.com.evil.net", list)).toBe(false);
    expect(hostMatchesAllowlist("x.example.com", list)).toBe(false);
  });
  it("assertAllowedEmbedUrl enforces https, no creds, no ports, no IPs, allowlist", () => {
    expect(assertAllowedEmbedUrl("https://games.example.com/play", list).hostname).toBe("games.example.com");
    for (const bad of ["http://games.example.com/", "https://u:p@games.example.com/", "https://games.example.com:8443/", "https://93.184.216.34/", "https://other.com/", "javascript:alert(1)", "not a url"]) {
      expect(() => assertAllowedEmbedUrl(bad, list)).toThrow(UnsafeUrlError);
    }
  });
});

describe("hrefs and redirects", () => {
  it("isSafeHref allows internal paths and https only", () => {
    expect(isSafeHref("/games?sort=new")).toBe(true);
    expect(isSafeHref("https://example.com/x")).toBe(true);
    for (const bad of ["//evil.com", "javascript:alert(1)", "data:text/html,x", "http://example.com", "/\\evil.com", "https://user:pw@x.com"]) expect(isSafeHref(bad)).toBe(false);
  });
  it("safeRedirectPath only returns same-site non-API paths", () => {
    expect(safeRedirectPath("/admin/games")).toBe("/admin/games");
    expect(safeRedirectPath("https://evil.com")).toBe("/admin/dashboard");
    expect(safeRedirectPath("//evil.com")).toBe("/admin/dashboard");
    expect(safeRedirectPath("/api/auth/logout")).toBe("/admin/dashboard");
    expect(safeRedirectPath("/\\evil.com")).toBe("/admin/dashboard");
    expect(safeRedirectPath(null, "/x")).toBe("/x");
  });
});

describe("SSRF: DNS checks", () => {
  beforeEach(() => lookup.mockReset());
  afterEach(() => vi.unstubAllGlobals());

  it("blocks internal hostnames without resolving", async () => {
    await expect(assertPublicHost("localhost")).rejects.toThrow(UnsafeUrlError);
    await expect(assertPublicHost("metadata.google.internal")).rejects.toThrow(UnsafeUrlError);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("blocks hosts where ANY resolved address is private", async () => {
    lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.5", family: 4 }]);
    await expect(assertPublicHost("mixed.example.com")).rejects.toThrow(/private/);
  });

  it("allows hosts resolving only to public addresses", async () => {
    lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    await expect(assertPublicHost("public.example.com")).resolves.toBeUndefined();
  });

  it("re-validates every redirect hop (DNS-rebind / redirect to internal)", async () => {
    lookup.mockImplementation(async (host: string) => (host === "start.example.com" ? [{ address: "93.184.216.34", family: 4 }] : [{ address: "127.0.0.1", family: 4 }]));
    const fetchMock = vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://rebind.example.com/admin" } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(safeServerFetch("https://start.example.com/", { allowlist: ["start.example.com", "rebind.example.com"] })).rejects.toThrow(/private/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refuses redirects to hosts outside the allowlist", async () => {
    lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 301, headers: { location: "https://elsewhere.com/" } })));
    await expect(safeServerFetch("https://games.example.com/", { allowlist: ["games.example.com"] })).rejects.toThrow(/allowlist/);
  });

  it("caps response size", async () => {
    lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x".repeat(5000), { status: 200 })));
    await expect(safeServerFetch("https://games.example.com/", { allowlist: ["games.example.com"], maxBytes: 1000 })).rejects.toThrow(/too large/);
  });

  it("denies by default when no allowlist is given (egress filtering)", async () => {
    lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    await expect(safeServerFetch("https://public.example.com/")).rejects.toThrow(/allowlist/);
  });

  it("blocks literal private IPs and non-https", async () => {
    await expect(safeServerFetch("https://169.254.169.254/latest/meta-data")).rejects.toThrow(UnsafeUrlError);
    await expect(safeServerFetch("http://example.com/")).rejects.toThrow(/https/);
  });
});
