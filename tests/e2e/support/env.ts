/**
 * Environment shared by playwright.config.ts, global setup and the specs.
 * Loads .env.test then .env.local (variables already set in the shell win),
 * and derives the dedicated e2e database name so the dev database is never
 * touched.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
export const AUTH_DIR = path.join(REPO_ROOT, "tests/e2e/.auth");
export const CREDS_FILE = path.join(AUTH_DIR, "creds.json");
export const DIST_GAMES_DIR = path.join(REPO_ROOT, "dist-games");

let loaded = false;

/** Loads env files once. process.loadEnvFile never overrides existing variables. */
export function loadE2eEnv(): void {
  if (loaded) return;
  loaded = true;
  for (const f of [".env.test", ".env.local"]) {
    const p = path.join(REPO_ROOT, f);
    if (existsSync(p)) process.loadEnvFile(p);
  }
}

export function e2eDbName(): string {
  loadE2eEnv();
  return process.env.E2E_MONGODB_DB || "blizzardverse_e2e";
}

/** Base URL of the app under test. Must equal APP_URL (Origin checks compare against it). */
export function appUrl(): string {
  loadE2eEnv();
  return (process.env.E2E_BASE_URL || process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
}

export function appOrigin(): string {
  return new URL(appUrl()).origin;
}

/**
 * Environment for the app server, scripts and admin creation during e2e:
 * the dedicated test database, APP_ENV=test, and TRUSTED_PROXY_HOPS=1 so
 * every test can send its own X-Forwarded-For and get isolated rate-limit
 * buckets (see support/fixtures.ts).
 */
export function e2eServerEnv(): Record<string, string> {
  loadE2eEnv();
  const base: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (typeof v === "string") base[k] = v;
  return {
    ...base,
    APP_ENV: "test",
    APP_URL: appUrl(),
    MONGODB_DB: e2eDbName(),
    TRUSTED_PROXY_HOPS: "1",
    RATE_LIMIT_DRIVER: process.env.E2E_RATE_LIMIT_DRIVER || process.env.RATE_LIMIT_DRIVER || "redis",
    EMAIL_PROVIDER: "none",
    LOG_LEVEL: process.env.E2E_LOG_LEVEL || "warn",
  };
}
