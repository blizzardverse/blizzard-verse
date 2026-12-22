import { afterEach, describe, expect, it, vi } from "vitest";

const BASE = { ...process.env };

async function loadEnv(overrides: Record<string, string | undefined>) {
  vi.resetModules();
  const next: NodeJS.ProcessEnv = { ...BASE };
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  process.env = next;
  const mod = await import("@/config/env");
  return mod.env;
}

describe("environment validation", () => {
  afterEach(() => {
    process.env = { ...BASE };
  });

  it("accepts the test configuration", async () => {
    const env = await loadEnv({});
    expect(env().APP_URL).toMatch(/^http/);
  });

  it("requires long secrets", async () => {
    const env = await loadEnv({ SESSION_SECRET: "short" });
    expect(() => env()).toThrow(/SESSION_SECRET/);
  });

  it("requires REDIS_URL for the redis rate limiter", async () => {
    const env = await loadEnv({ RATE_LIMIT_DRIVER: "redis", REDIS_URL: undefined });
    expect(() => env()).toThrow(/REDIS_URL/);
  });

  it("refuses memory rate limiting and local storage in production", async () => {
    const env = await loadEnv({ NODE_ENV: "production", APP_ENV: "production", RATE_LIMIT_DRIVER: "memory", STORAGE_DRIVER: "local", GAME_ORIGIN: "https://play.example.com/games", APP_URL: "https://example.com" });
    expect(() => env()).toThrow(/RATE_LIMIT_DRIVER[\s\S]*STORAGE_DRIVER|STORAGE_DRIVER[\s\S]*RATE_LIMIT_DRIVER/);
  });

  it("requires a separate game origin in production", async () => {
    const env = await loadEnv({ NODE_ENV: "production", APP_ENV: "staging", APP_URL: "https://example.com", GAME_ORIGIN: "https://example.com/games" });
    expect(() => env()).toThrow(/GAME_ORIGIN/);
  });

  it("requires full S3 config for the s3 driver and resend config for resend", async () => {
    const s3 = await loadEnv({ STORAGE_DRIVER: "s3", S3_BUCKET: undefined, S3_ENDPOINT: undefined });
    expect(() => s3()).toThrow(/S3_ENDPOINT|S3_BUCKET/);
    const resend = await loadEnv({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: undefined });
    expect(() => resend()).toThrow(/RESEND_API_KEY/);
  });
});
