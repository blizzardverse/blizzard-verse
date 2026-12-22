import { describe, expect, it } from "vitest";
import { parseEnv } from "@/config/env";
import { checkEgressTarget, derivedAllowlist, egressPolicy, stripCredentialHeaders, type Resolver } from "@/server/security/egress";

const dns: Record<string, string[]> = {
  "api.resend.com": ["104.18.1.1"],
  "acct.r2.cloudflarestorage.com": ["172.66.0.1"],
  "hooks.slack.com": ["54.1.2.3"],
  "rebind.games.example": ["169.254.169.254"],
  "v6private.games.example": ["2606:4700::1", "fd00::5"],
  "cdn.games.example": ["93.184.216.34"],
  "evil.example.net": ["93.184.216.35"],
};
const fakeResolve: Resolver = async (h) => {
  const r = dns[h];
  if (!r) throw new Error("ENOTFOUND");
  return r;
};

const prodPolicy = { allowlist: ["api.resend.com", "acct.r2.cloudflarestorage.com", "hooks.slack.com", "*.games.example"], allowLocalHttp: false };

describe("egress allowlist decisions", () => {
  it("allows allowlisted https hosts with public DNS", async () => {
    expect(await checkEgressTarget("https://api.resend.com/emails", prodPolicy, fakeResolve)).toEqual({ ok: true });
    expect(await checkEgressTarget("https://cdn.games.example/x", prodPolicy, fakeResolve)).toEqual({ ok: true });
  });

  it("blocks non-allowlisted hosts, http, credentials", async () => {
    expect(await checkEgressTarget("https://evil.example.net/", prodPolicy, fakeResolve)).toMatchObject({ ok: false, reason: "not_allowlisted" });
    expect(await checkEgressTarget("http://api.resend.com/", prodPolicy, fakeResolve)).toMatchObject({ ok: false, reason: "protocol" });
    expect(await checkEgressTarget("https://u:p@api.resend.com/", prodPolicy, fakeResolve)).toMatchObject({ ok: false, reason: "credentials" });
    expect(await checkEgressTarget("ftp://api.resend.com/", prodPolicy, fakeResolve)).toMatchObject({ ok: false, reason: "protocol" });
    expect(await checkEgressTarget("not a url", prodPolicy, fakeResolve)).toMatchObject({ ok: false, reason: "invalid_url" });
  });

  it("wildcards match subdomains only, not the apex or lookalikes", async () => {
    expect(await checkEgressTarget("https://games.example/", prodPolicy, fakeResolve)).toMatchObject({ ok: false, reason: "not_allowlisted" });
    expect(await checkEgressTarget("https://evilgames.example/", prodPolicy, fakeResolve)).toMatchObject({ ok: false, reason: "not_allowlisted" });
  });

  it("blocks allowlisted names resolving to private / metadata ranges (DNS rebinding)", async () => {
    expect(await checkEgressTarget("https://rebind.games.example/", prodPolicy, fakeResolve)).toMatchObject({ ok: false, reason: "private_address" });
    expect(await checkEgressTarget("https://v6private.games.example/", prodPolicy, fakeResolve)).toMatchObject({ ok: false, reason: "private_address" });
    expect(await checkEgressTarget("https://unknown.games.example/", prodPolicy, fakeResolve)).toMatchObject({ ok: false, reason: "unresolvable" });
  });

  it("blocks internal hostnames and private IP literals even if allowlisted", async () => {
    const p = { allowlist: ["metadata.google.internal", "10.0.0.5", "localhost"], allowLocalHttp: false };
    expect(await checkEgressTarget("https://metadata.google.internal/", p, fakeResolve)).toMatchObject({ ok: false });
    expect(await checkEgressTarget("https://10.0.0.5/", p, fakeResolve)).toMatchObject({ ok: false, reason: "private_address" });
    expect(await checkEgressTarget("http://localhost:3100/", p, fakeResolve)).toMatchObject({ ok: false, reason: "protocol" });
  });

  it("allows http to allowlisted localhost only in development", async () => {
    const dev = { allowlist: ["127.0.0.1"], allowLocalHttp: true };
    expect(await checkEgressTarget("http://127.0.0.1:9000/bucket", dev, fakeResolve)).toEqual({ ok: true });
    expect(await checkEgressTarget("http://localhost:9000/", dev, fakeResolve)).toMatchObject({ ok: false, reason: "not_allowlisted" });
    expect(await checkEgressTarget("http://cdn.games.example/", { ...dev, allowlist: ["cdn.games.example"] }, fakeResolve)).toMatchObject({ ok: false, reason: "protocol" });
  });

  it("derives service hosts from configuration", () => {
    const parsed = parseEnv({
      ...process.env,
      STORAGE_DRIVER: "s3",
      S3_ENDPOINT: "https://acct.r2.cloudflarestorage.com",
      S3_BUCKET: "b",
      S3_ACCESS_KEY_ID: "id",
      S3_SECRET_ACCESS_KEY: "secret",
      EMAIL_PROVIDER: "resend",
      RESEND_API_KEY: "re_x",
      EMAIL_FROM: "a@b.example",
      ALERT_WEBHOOK_URL: "https://hooks.slack.com/services/x",
      EGRESS_ALLOWLIST: "api.example.org, *.cdn.example",
    });
    if (!parsed.ok) throw new Error(parsed.issues.join("\n"));
    expect(derivedAllowlist(parsed.env)).toEqual(expect.arrayContaining(["acct.r2.cloudflarestorage.com", "api.resend.com", "cloud.mongodb.com", "hooks.slack.com"]));
    expect(egressPolicy(parsed.env).allowlist).toEqual(expect.arrayContaining(["api.example.org", "*.cdn.example"]));
  });

  it("drops credential headers for cross-host redirects", () => {
    const h = stripCredentialHeaders(new Headers({ authorization: "AWS4 x", cookie: "a=b", "x-amz-security-token": "t", "x-api-key": "k", "content-type": "text/plain", "user-agent": "bv" }));
    expect([...h.keys()].sort()).toEqual(["content-type", "user-agent"]);
  });
});
