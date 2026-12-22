import { describe, expect, it } from "vitest";
import { buildCsp, buildPermissionsPolicy, buildTrustedTypesReportOnlyCsp, corsDecision, reportingHeaders } from "@/server/security/headers";
import { parseCspReports, shouldEmitCspEvent } from "@/server/security/csp-report";

const app = "https://blizzardverse.example";

describe("security headers", () => {
  const csp = buildCsp({ nonce: "abc", isDev: false, appOrigin: app, gameOrigin: "https://play.cdn.example", mediaOrigin: "https://media.cdn.example" });
  it("CSP limits img/connect to configured hosts and reports", () => {
    expect(csp).toMatch(/script-src 'self' 'nonce-abc' 'strict-dynamic';/);
    expect(csp).toMatch(/img-src 'self' blob: data: https:\/\/media\.cdn\.example https:\/\/play\.cdn\.example https:\/\/pagead2/);
    expect(csp).not.toMatch(/img-src[^;]* https:;/);
    expect(csp).toMatch(/connect-src 'self' https:\/\/pagead2\.googlesyndication\.com;/);
    expect(csp).toMatch(/frame-ancestors 'none'/);
    expect(csp).toContain(`report-uri ${app}/api/csp-report`);
    expect(csp).toContain("report-to csp-endpoint");
    expect(csp).not.toContain("unsafe-eval");
  });
  it("Trusted Types are report-only", () => {
    expect(buildTrustedTypesReportOnlyCsp(app)).toMatch(/^require-trusted-types-for 'script'; trusted-types nextjs nextjs#bundler/);
    expect(reportingHeaders(app)["Reporting-Endpoints"]).toBe(`csp-endpoint="${app}/api/csp-report"`);
  });
  it("Permissions-Policy delegates fullscreen/gamepad only to self + game origin", () => {
    const pp = buildPermissionsPolicy("https://play.cdn.example");
    expect(pp).toContain('fullscreen=(self "https://play.cdn.example")');
    expect(pp).toContain('gamepad=(self "https://play.cdn.example")');
    expect(pp).toContain("camera=()");
    expect(pp).not.toContain("*");
  });
  it("CORS: only APP_URL preflights succeed; never a wildcard", () => {
    expect(corsDecision("GET", "https://evil.example", [app])).toEqual({ kind: "pass" });
    expect(corsDecision("OPTIONS", "https://evil.example", [app])).toEqual({ kind: "reject" });
    expect(corsDecision("OPTIONS", null, [app])).toEqual({ kind: "reject" });
    const ok = corsDecision("OPTIONS", app, [app]);
    expect(ok.kind).toBe("preflight-ok");
    if (ok.kind === "preflight-ok") expect(ok.headers["Access-Control-Allow-Origin"]).toBe(app);
  });
});

describe("CSP report parsing", () => {
  it("reduces legacy and Reporting API reports to non-identifying fields", () => {
    const legacy = parseCspReports({ "csp-report": { "document-uri": "https://x.example/games/a?email=a@b.c", "effective-directive": "script-src-elem", "blocked-uri": "https://evil.example/x.js?token=1", disposition: "enforce", "script-sample": "alert(1)" } });
    expect(legacy).toEqual([{ directive: "script-src-elem", blocked: "https://evil.example", path: "/games/a", disposition: "enforce" }]);
    const modern = parseCspReports([{ type: "csp-violation", body: { documentURL: "https://x.example/", effectiveDirective: "require-trusted-types-for", blockedURL: "trusted-types-sink", disposition: "report" } }, { type: "deprecation", body: {} }]);
    expect(modern).toEqual([{ directive: "require-trusted-types-for", blocked: "trusted-types-sink", path: "/", disposition: "report" }]);
    expect(parseCspReports({ nope: 1 })).toEqual([]);
  });
  it("dedupes per signature per minute", () => {
    const v = { directive: "img-src", blocked: "https://a.example", path: "/", disposition: "enforce" as const };
    expect(shouldEmitCspEvent(v, 1_000)).toBe(true);
    expect(shouldEmitCspEvent(v, 30_000)).toBe(false);
    expect(shouldEmitCspEvent(v, 62_000)).toBe(true);
  });
});

describe("monetization CSP (Request M-1)", () => {
  const base = { nonce: "n", isDev: false, appOrigin: app, gameOrigin: "https://play.cdn.example", mediaOrigin: "https://media.cdn.example" };
  it("keeps the tight default when ads are disabled", () => {
    const csp = buildCsp(base);
    expect(csp).not.toContain("doubleclick");
    expect(csp).not.toContain("adtrafficquality");
  });
  it("adds Google ad hosts to img/connect when enabled, keeping nonce + strict-dynamic", () => {
    const csp = buildCsp({ ...base, ads: true });
    expect(csp).toMatch(/img-src [^;]*https:\/\/\*\.g\.doubleclick\.net/);
    expect(csp).toMatch(/connect-src [^;]*https:\/\/fundingchoicesmessages\.google\.com/);
    expect(csp).toMatch(/script-src 'self' 'nonce-n' 'strict-dynamic'/);
  });
});
