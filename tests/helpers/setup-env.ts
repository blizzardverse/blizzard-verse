/**
 * Runs before every test file. Loads .env.local (existing env wins), fills in
 * safe test defaults, and gives every run its own database name and anon/IP
 * hash salt so rate-limit keys in a shared Redis never collide across runs.
 */
import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const defaults: Record<string, string> = {
  APP_ENV: "test",
  APP_URL: "http://localhost:3000",
  GAME_ORIGIN: "http://127.0.0.1:3100/games",
  MEDIA_PUBLIC_URL: "http://127.0.0.1:3100/media",
  MONGODB_URI: "mongodb://127.0.0.1:27017",
  REDIS_URL: "redis://127.0.0.1:6379",
  SESSION_SECRET: randomBytes(32).toString("base64url"),
  SCORE_SIGNING_SECRET: randomBytes(32).toString("base64url"),
  CRON_SECRET: randomBytes(32).toString("base64url"),
  EMAIL_PROVIDER: "none",
  LOG_LEVEL: "error",
};
for (const [k, v] of Object.entries(defaults)) if (!process.env[k]) process.env[k] = v;

const runId = `${Date.now().toString(36)}_${randomBytes(3).toString("hex")}`;
process.env.MONGODB_DB = `bv_test_${runId}`;
process.env.ANON_ID_SALT = `test-salt-${runId}`;
process.env.EMAIL_PROVIDER = "none";
process.env.LOG_LEVEL = process.env.TEST_LOG_LEVEL ?? "error";
