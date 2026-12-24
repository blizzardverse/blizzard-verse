import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { estimateEntropyBits, mongoUriHasPassword, mongoUriTlsIssues, parseEnv, secretQualityIssues } from "@/config/env";

const rnd = () => randomBytes(48).toString("base64");
const key = () => `k1:${randomBytes(32).toString("base64")}`;

function prodEnv(over: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    NODE_ENV: "production",
    APP_ENV: "production",
    APP_URL: "https://blizzardverse.example",
    GAME_ORIGIN: "https://play.blizzardverse-cdn.example/games",
    MEDIA_PUBLIC_URL: "https://media.blizzardverse-cdn.example",
    MONGODB_URI: "mongodb+srv://app:pw@cluster0.abcd.mongodb.net/?retryWrites=true",
    REDIS_URL: "rediss://default:pw@redis.example:6380",
    RATE_LIMIT_DRIVER: "redis",
    TRUSTED_PROXY_HOPS: "1",
    SESSION_SECRET: rnd(),
    SCORE_SIGNING_SECRET: rnd(),
    ANON_ID_SALT: rnd(),
    CRON_SECRET: rnd(),
    DATA_ENCRYPTION_KEYS: key(),
    STORAGE_DRIVER: "s3",
    S3_ENDPOINT: "https://acct.r2.cloudflarestorage.com",
    S3_BUCKET: "bv",
    S3_ACCESS_KEY_ID: "id",
    S3_SECRET_ACCESS_KEY: "secret",
    EMAIL_PROVIDER: "none",
    ...over,
  };
}

function issues(over: Record<string, string | undefined>): string[] {
  const r = parseEnv(prodEnv(over));
  return r.ok ? [] : r.issues;
}

/** The list `pnpm env:new` prints, with the two addresses filled in. */
function newEnv(): Record<string, string> {
  const text = execFileSync(process.execPath, ["--import", "tsx", "scripts/new-env.ts", "https://blizzardverse.example"], { encoding: "utf8" });
  return { NODE_ENV: "production", ...Object.fromEntries(text.split("\n").filter((l) => /^[A-Z]/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)])) };
}

describe("a site without uploads", () => {
  it("runs with what `pnpm env:new` prints plus the two addresses, and nothing else", () => {
    const e = newEnv();
    expect(e.MONGODB_URI).toBe("");
    expect(parseEnv(e).ok).toBe(false);
    const r = parseEnv({ ...e, MONGODB_URI: "mongodb+srv://app:pw@cluster0.abcd.mongodb.net/", REDIS_URL: "rediss://default:pw@eu1-x.upstash.io:6379" });
    expect(r.ok ? [] : r.issues).toEqual([]);
    expect(newEnv().SESSION_SECRET).not.toBe(e.SESSION_SECRET);
  });
  it("still wants both upload addresses when uploads are on", () => {
    expect(issues({ GAME_ORIGIN: undefined }).join()).toMatch(/GAME_ORIGIN is required/);
    expect(issues({ MEDIA_PUBLIC_URL: "" }).join()).toMatch(/MEDIA_PUBLIC_URL is required/);
    expect(issues({ STORAGE_DRIVER: "none", GAME_ORIGIN: undefined, MEDIA_PUBLIC_URL: undefined })).toEqual([]);
    expect(issues({ STORAGE_DRIVER: "local" }).join()).toMatch(/STORAGE_DRIVER/);
  });
});

describe("production env rules", () => {
  it("accepts a well-formed production config", () => {
    expect(issues({})).toEqual([]);
  });

  it("requires https for public URLs, S3 and webhooks", () => {
    expect(issues({ MEDIA_PUBLIC_URL: "http://media.example" }).join()).toMatch(/MEDIA_PUBLIC_URL must use https/);
    expect(issues({ S3_ENDPOINT: "http://minio.example" }).join()).toMatch(/S3_ENDPOINT must use https/);
    expect(issues({ ALERT_WEBHOOK_URL: "http://hooks.example" }).join()).toMatch(/ALERT_WEBHOOK_URL/);
  });

  it("requires rediss:// and TLS MongoDB", () => {
    expect(issues({ REDIS_URL: "redis://redis.example:6379" }).join()).toMatch(/rediss/);
    expect(issues({ MONGODB_URI: "mongodb://db.example:27017" }).join()).toMatch(/MONGODB_URI must use TLS/);
    expect(issues({ MONGODB_URI: "mongodb+srv://c.example/?tlsAllowInvalidCertificates=true" }).join()).toMatch(/tlsallowinvalidcertificates/);
    expect(issues({ MONGODB_ADMIN_URI: "mongodb://db.example/?tls=false" }).join()).toMatch(/MONGODB_ADMIN_URI/);
    expect(issues({ MONGODB_URI: "mongodb://db.example:27017/?tls=true" })).toEqual([]);
  });

  it("requires a data encryption keyring", () => {
    expect(issues({ DATA_ENCRYPTION_KEYS: undefined }).join()).toMatch(/DATA_ENCRYPTION_KEYS/);
    expect(issues({ DATA_ENCRYPTION_KEYS: "k1:dG9vc2hvcnQ=" }).join()).toMatch(/32 bytes/);
  });

  it("rejects reused, placeholder and low-entropy secrets", () => {
    const s = rnd();
    expect(issues({ SESSION_SECRET: s, CRON_SECRET: s }).join()).toMatch(/CRON_SECRET must not reuse the value of SESSION_SECRET/);
    expect(issues({ SCORE_SIGNING_SECRET: "changeme-changeme-changeme-changeme-123" }).join()).toMatch(/placeholder/);
    expect(issues({ ANON_ID_SALT: "abababababababababababababababababababab" }).join()).toMatch(/entropy/);
  });

  it("X509 needs the client certificate and no password in the URI", () => {
    expect(issues({ MONGODB_AUTH_MECHANISM: "X509", MONGODB_URI: "mongodb+srv://cluster0.abcd.mongodb.net/" }).join()).toMatch(/MONGODB_TLS_CERT_KEY_PEM/);
    expect(issues({ MONGODB_AUTH_MECHANISM: "X509", MONGODB_TLS_CERT_KEY_PEM: "LS0t" }).join()).toMatch(/must not contain a password/);
    expect(issues({ MONGODB_AUTH_MECHANISM: "AWS_IAM", MONGODB_URI: "mongodb+srv://cluster0.abcd.mongodb.net/" })).toEqual([]);
  });

  it("CI runs with APP_ENV=test keep http/localhost", () => {
    const r = parseEnv(prodEnv({ APP_ENV: "test", APP_URL: "http://localhost:3000", REDIS_URL: "redis://127.0.0.1:6379", MONGODB_URI: "mongodb://127.0.0.1", DATA_ENCRYPTION_KEYS: undefined, GAME_ORIGIN: "http://127.0.0.1:3100/games" }));
    expect(r.ok ? [] : r.issues).toEqual([]);
  });

  it("development needs none of the production rules", () => {
    const r = parseEnv({ APP_URL: "http://localhost:3000", GAME_ORIGIN: "http://127.0.0.1:3100/games", MEDIA_PUBLIC_URL: "http://127.0.0.1:3100/media", MONGODB_URI: "mongodb://127.0.0.1", RATE_LIMIT_DRIVER: "memory", SESSION_SECRET: "x".repeat(32), SCORE_SIGNING_SECRET: "x".repeat(32), ANON_ID_SALT: "x".repeat(16), CRON_SECRET: "x".repeat(24) });
    expect(r.ok).toBe(true);
  });

  it("validates EGRESS_ALLOWLIST entries", () => {
    expect(issues({ EGRESS_ALLOWLIST: "api.example.org, *.cdn.example" })).toEqual([]);
    expect(issues({ EGRESS_ALLOWLIST: "https://api.example.org/path" }).join()).toMatch(/EGRESS_ALLOWLIST/);
  });
});

describe("helpers", () => {
  it("entropy and secret quality", () => {
    expect(estimateEntropyBits("aaaa")).toBe(0);
    expect(estimateEntropyBits(rnd())).toBeGreaterThan(200);
    expect(secretQualityIssues(rnd())).toEqual([]);
    expect(secretQualityIssues("short")).not.toEqual([]);
  });
  it("mongo URI helpers", () => {
    expect(mongoUriHasPassword("mongodb+srv://u:p@h/")).toBe(true);
    expect(mongoUriHasPassword("mongodb+srv://h/?authMechanism=MONGODB-X509")).toBe(false);
    expect(mongoUriTlsIssues("mongodb+srv://h/")).toEqual([]);
    expect(mongoUriTlsIssues("mongodb://h/?ssl=true")).toEqual([]);
  });
});

describe("monetization env (Request M-2)", () => {
  it("refuses H5 ads test mode in production but allows it for APP_ENV=test", () => {
    expect(issues({ NEXT_PUBLIC_H5_ADS_TEST: "on", NEXT_PUBLIC_H5_GAMES_ADS: "enabled", NEXT_PUBLIC_ADSENSE_PUBLISHER_ID: "ca-pub-1234567890123456" }).join()).toMatch(/NEXT_PUBLIC_H5_ADS_TEST/);
    expect(issues({ NEXT_PUBLIC_ADSENSE_PUBLISHER_ID: "pub-123" }).join()).toMatch(/NEXT_PUBLIC_ADSENSE_PUBLISHER_ID/);
  });
});
