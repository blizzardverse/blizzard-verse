/**
 * Unit tests for the posture helpers.
 * Run: pnpm security:test   (tsx --conditions=react-server --test scripts/security/lib/*.test.ts)
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateAccessList, evaluateUsers } from "./atlas";
import { digestAuthorization, parseDigestChallenge } from "./digest";
import { registrableDomain } from "./domains";
import { envChecks } from "./env-checks";
import { analyzeCookies, analyzeCors, analyzeDocumentHeaders } from "./headers";
import { lintNpmrc, lintPnpmLockfile } from "./lockfile";
import { unpinnedActionRefs } from "./repo-checks";
import { isListing } from "./storage";

describe("digest auth", () => {
  it("matches the RFC 2617 §3.5 test vector", () => {
    const ch = parseDigestChallenge('Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"');
    assert.ok(ch);
    assert.equal(ch.algorithm, "MD5");
    const header = digestAuthorization(ch, { username: "Mufasa", password: "Circle Of Life", method: "GET", uri: "/dir/index.html", nc: 1, cnonce: "0a4f113b" });
    assert.match(header, /response="6629fae49393a05397450978507c4ef1"/);
    assert.match(header, /opaque="5ccc069c403ebaf9f0171e9517f40e41"/);
    assert.match(header, /qop=auth, nc=00000001/);
  });
  it("parses Atlas-style challenges and rejects non-digest", () => {
    const ch = parseDigestChallenge('Digest realm="MMS Public API", domain="", nonce="abc/def+==", algorithm=MD5, qop="auth", stale=false');
    assert.equal(ch?.realm, "MMS Public API");
    assert.equal(ch?.nonce, "abc/def+==");
    assert.equal(parseDigestChallenge('Basic realm="x"'), null);
    assert.equal(parseDigestChallenge(null), null);
  });
  it("supports SHA-256", () => {
    const ch = parseDigestChallenge('Digest realm="r", nonce="n", algorithm=SHA-256, qop="auth"');
    assert.equal(ch?.algorithm, "SHA-256");
    assert.ok(ch && /response="[0-9a-f]{64}"/.test(digestAuthorization(ch, { username: "u", password: "p", method: "GET", uri: "/" })));
  });
});

describe("registrableDomain", () => {
  it("handles common and multi-label suffixes", () => {
    assert.equal(registrableDomain("play.blizzardverse-cdn.com"), "blizzardverse-cdn.com");
    assert.equal(registrableDomain("www.example.co.uk"), "example.co.uk");
    assert.equal(registrableDomain("app-git-x.vercel.app"), "app-git-x.vercel.app");
    assert.equal(registrableDomain("127.0.0.1"), "127.0.0.1");
    assert.equal(registrableDomain("localhost"), "localhost");
  });
});

const goodSecret = () => Buffer.from(crypto.getRandomValues(new Uint8Array(48))).toString("base64");

function prodEnv(): Record<string, string> {
  return {
    APP_URL: "https://blizzardverse.com",
    GAME_ORIGIN: "https://play.blizzardverse-cdn.com",
    MEDIA_PUBLIC_URL: "https://media.blizzardverse-cdn.com",
    MONGODB_URI: "mongodb+srv://cluster0.abcde.mongodb.net/?authMechanism=MONGODB-X509",
    MONGODB_AUTH_MECHANISM: "X509",
    MONGODB_TLS_CERT_KEY_PEM: "LS0tLS1CRUdJTi0tLS0t",
    REDIS_URL: "rediss://bv-app:pw-not-shared-123@redis.example.com:6380",
    RATE_LIMIT_DRIVER: "redis",
    TRUSTED_PROXY_HOPS: "1",
    SESSION_SECRET: goodSecret(),
    SCORE_SIGNING_SECRET: goodSecret(),
    ANON_ID_SALT: goodSecret(),
    CRON_SECRET: goodSecret(),
    DATA_ENCRYPTION_KEYS: `k1:${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64")}`,
    STORAGE_DRIVER: "s3",
    S3_ENDPOINT: "https://acct.r2.cloudflarestorage.com",
    S3_BUCKET: "bv-games",
    S3_ACCESS_KEY_ID: "id",
    S3_SECRET_ACCESS_KEY: goodSecret(),
    EMAIL_PROVIDER: "resend",
    RESEND_API_KEY: "re_x",
    EMAIL_FROM: "BV <no-reply@blizzardverse.com>",
    ALERT_WEBHOOK_URL: "https://hooks.example.com/x",
  };
}

describe("envChecks", () => {
  it("passes a hardened production env", () => {
    const failures = envChecks(prodEnv(), "production").filter((r) => r.status === "fail");
    assert.deepEqual(failures, []);
  });
  it("fails insecure production settings", () => {
    const env: Record<string, string> = { ...prodEnv(), REDIS_URL: "redis://:pw@redis.example.com:6379", GAME_ORIGIN: "https://games.blizzardverse.com", CRON_SECRET: "" };
    env.SCORE_SIGNING_SECRET = env.SESSION_SECRET ?? "";
    const failed = new Set(envChecks(env, "production").filter((r) => r.status === "fail").map((r) => r.id));
    for (const id of ["env.redis.tls", "env.isolation.game_origin", "env.secrets.distinct", "env.secrets.quality"]) assert.ok(failed.has(id), id);
  });
  it("downgrades production-only rules to warnings in development", () => {
    const env = { ...prodEnv(), REDIS_URL: "redis://127.0.0.1:6379", APP_URL: "http://localhost:3000", GAME_ORIGIN: "http://127.0.0.1:3100/games", MEDIA_PUBLIC_URL: "http://127.0.0.1:3100/media", MONGODB_URI: "mongodb://127.0.0.1:27017", MONGODB_AUTH_MECHANISM: "SCRAM" };
    const results = envChecks(env, "development");
    const tls = results.find((r) => r.id === "env.redis.tls");
    assert.equal(tls?.status, "warn");
    assert.equal(results.find((r) => r.id === "env.isolation.game_origin")?.status, "pass");
  });
});

describe("headers", () => {
  it("accepts a strict document response", () => {
    const h = new Headers({
      "content-security-policy": "default-src 'self'; script-src 'self' 'nonce-abc' 'strict-dynamic'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
      "strict-transport-security": "max-age=63072000; includeSubDomains; preload",
      "x-frame-options": "DENY",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
      "permissions-policy": "camera=()",
      "cross-origin-resource-policy": "same-origin",
      "cross-origin-opener-policy": "same-origin",
    });
    assert.deepEqual(analyzeDocumentHeaders(h, true).filter((r) => r.status !== "pass"), []);
  });
  it("flags weak headers", () => {
    const h = new Headers({ "content-security-policy": "script-src 'self' 'unsafe-eval'", "x-powered-by": "Next.js", "referrer-policy": "unsafe-url" });
    const failed = new Set(analyzeDocumentHeaders(h, true).filter((r) => r.status === "fail").map((r) => r.id));
    for (const id of ["headers.page.csp", "headers.page.hsts", "headers.page.nosniff", "headers.page.powered_by", "headers.page.referrer"]) assert.ok(failed.has(id), id);
  });
  it("checks cookie flags", () => {
    assert.equal(analyzeCookies(["__Host-bv_admin=x; Path=/; Secure; HttpOnly; SameSite=Strict"], true)[0]?.status, "pass");
    assert.equal(analyzeCookies(["bv_session=x; Path=/; HttpOnly; SameSite=Lax"], true)[0]?.status, "fail");
    assert.equal(analyzeCookies(["__Host-x=1; Path=/; Domain=example.com; Secure; HttpOnly; SameSite=Strict"], true)[0]?.status, "fail");
  });
  it("detects reflected CORS", () => {
    assert.equal(analyzeCors(new Headers({ "access-control-allow-origin": "https://evil.invalid", "access-control-allow-credentials": "true" }), "https://evil.invalid").status, "fail");
    assert.equal(analyzeCors(new Headers(), "https://evil.invalid").status, "pass");
  });
});

describe("atlas evaluation", () => {
  it("fails 0.0.0.0/0", () => {
    assert.equal(evaluateAccessList([{ cidrBlock: "0.0.0.0/0" }]).status, "fail");
    assert.equal(evaluateAccessList([{ cidrBlock: "10.0.0.0/8" }]).status, "warn");
    assert.equal(evaluateAccessList([{ ipAddress: "203.0.113.5", cidrBlock: "203.0.113.5/32" }]).status, "pass");
  });
  it("flags password users and broad roles", () => {
    const r = evaluateUsers([
      { username: "app", databaseName: "admin", x509Type: "NONE", awsIAMType: "NONE", roles: [{ roleName: "atlasAdmin", databaseName: "admin" }] },
      { username: "CN=runtime", databaseName: "$external", x509Type: "MANAGED", roles: [{ roleName: "readWrite", databaseName: "blizzardverse" }], scopes: [{ name: "c", type: "CLUSTER" }] },
    ]);
    assert.equal(r.find((x) => x.id === "atlas.users.static_password")?.status, "warn");
    assert.equal(r.find((x) => x.id === "atlas.users.least_privilege")?.status, "warn");
  });
});

describe("lockfile + repo", () => {
  it("accepts registry packages and rejects foreign tarballs/git", () => {
    const ok = "lockfileVersion: '9.0'\n\npackages:\n\n  zod@4.0.0:\n    resolution: {integrity: sha512-abc}\n";
    assert.deepEqual(lintPnpmLockfile(ok).findings, []);
    const bad = "lockfileVersion: '9.0'\n\npackages:\n\n  evil@1.0.0:\n    resolution: {tarball: https://evil.example/e.tgz}\n\n  g@1.0.0:\n    resolution: {commit: abc, repo: https://github.com/x/y, type: git}\n";
    assert.equal(lintPnpmLockfile(bad).findings.length, 3);
  });
  it("rejects registry overrides in .npmrc", () => {
    assert.deepEqual(lintNpmrc("auto-install-peers=true\n"), []);
    assert.equal(lintNpmrc("registry=https://npm.evil.example/\nstrict-ssl=false\n").length, 2);
  });
  it("detects unpinned actions", () => {
    const wf = "steps:\n  - uses: actions/checkout@v4\n  - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7\n  - uses: ./.github/actions/setup\n";
    assert.deepEqual(unpinnedActionRefs(wf), ["actions/checkout@v4"]);
  });
  it("recognises bucket listings", () => {
    assert.ok(isListing('<?xml version="1.0"?><ListBucketResult xmlns="x">'));
    assert.ok(!isListing("<Error><Code>AccessDenied</Code></Error>"));
  });
});
