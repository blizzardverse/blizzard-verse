/**
 * E2E global setup (not run for `playwright test --list`).
 *
 * 1. Verifies MongoDB is reachable at MONGODB_URI (fails fast with a clear message).
 * 2. Drops and recreates the dedicated e2e database (E2E_MONGODB_DB, default
 *    "blizzardverse_e2e"), then runs the project's own scripts against it:
 *    db:init, games:package, seed.
 * 3. Creates an owner, a limited editor (no games.publish), the "probe" accounts
 *    used for wrong-password tests and the newcomers of journey 7, via
 *    tests/e2e/support/create-admins.ts (argon2id through src/server/security/password.ts).
 * 4. Writes the generated credentials to tests/e2e/.auth/creds.json (gitignored).
 * 5. Clears rate-limit counters (bv:rl:*) in Redis when the redis driver is used.
 * 6. Has the running site build its pages again: they were built before this database had
 *    any games in it, so without ratings and leaderboards.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { MongoClient } from "mongodb";
import Redis from "ioredis";
import { AUTH_DIR, CREDS_FILE, REPO_ROOT, appUrl, e2eDbName, e2eServerEnv, loadE2eEnv } from "./support/env";
import type { Creds } from "./support/creds";

function fail(message: string): never {
  throw new Error(`\n\n[e2e setup] ${message}\n`);
}

async function assertMongo(uri: string): Promise<void> {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000 });
  try {
    await client.connect();
    await client.db("admin").command({ ping: 1 });
  } catch (err) {
    const reason = err instanceof Error ? err.message.split("\n")[0] : String(err);
    fail(
      [
        `MongoDB is not reachable at MONGODB_URI (${reason}).`,
        "The e2e suite needs a real database. Configure it in .env.local or .env.test (or the shell):",
        "  MONGODB_URI=mongodb+srv://<user>:<pass>@<cluster>/   (Atlas: allow your IP under Network Access)",
        `  E2E_MONGODB_DB=blizzardverse_e2e                       (optional; this database is DROPPED and re-seeded on every run)`,
        "Also required: REDIS_URL (or E2E_RATE_LIMIT_DRIVER=memory), SESSION_SECRET, SCORE_SIGNING_SECRET, ANON_ID_SALT, CRON_SECRET.",
        "See tests/e2e/README.md.",
      ].join("\n"),
    );
  } finally {
    await client.close().catch(() => undefined);
  }
}

async function resetDatabase(uri: string, db: string): Promise<void> {
  // Never drop the dev/prod database: the name must differ from MONGODB_DB and contain "e2e" or "test".
  if (["admin", "local", "config"].includes(db) || db === process.env.MONGODB_DB || !/(e2e|test)/i.test(db)) {
    fail(`Refusing to drop database "${db}". Set E2E_MONGODB_DB to a dedicated name containing "e2e" or "test".`);
  }
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    await client.connect();
    await client.db(db).dropDatabase();
  } finally {
    await client.close().catch(() => undefined);
  }
}

function run(label: string, args: string[], env: Record<string, string>): void {
  console.log(`[e2e setup] ${label}…`);
  const res = spawnSync(args[0] ?? "pnpm", args.slice(1), { cwd: REPO_ROOT, env: { ...process.env, ...env }, stdio: "inherit", timeout: 10 * 60_000 });
  if (res.status !== 0) fail(`${label} failed (exit ${res.status ?? "signal " + String(res.signal)}). See the output above.`);
}

function password(): string {
  // Satisfies passwordSchema: upper, lower, digit, 12+ chars.
  return `Bv${randomBytes(18).toString("base64url")}9a`;
}

async function clearRateLimits(env: Record<string, string>): Promise<void> {
  if (env.RATE_LIMIT_DRIVER !== "redis" || !env.REDIS_URL) return;
  const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1, lazyConnect: true, connectTimeout: 5000 });
  try {
    await redis.connect();
    let cursor = "0";
    do {
      const [next, keys] = await redis.scan(cursor, "MATCH", "bv:rl:*", "COUNT", 500);
      cursor = next;
      if (keys.length) await redis.del(...keys);
    } while (cursor !== "0");
  } catch (err) {
    fail(`Redis is not reachable at REDIS_URL (${err instanceof Error ? err.message : String(err)}). Start Redis or set E2E_RATE_LIMIT_DRIVER=memory.`);
  } finally {
    redis.disconnect();
  }
}

export default async function globalSetup(): Promise<void> {
  loadE2eEnv();
  const uri = process.env.MONGODB_URI;
  if (!uri) fail("MONGODB_URI is not set. Add it to .env.local or .env.test (see tests/e2e/README.md).");
  await assertMongo(uri);

  const db = e2eDbName();
  const env = e2eServerEnv();
  if (env.MONGODB_DB !== db) fail("internal: server env does not use the e2e database");
  await resetDatabase(uri, db);
  await clearRateLimits(env);

  const tsx = ["pnpm", "exec", "tsx", "--conditions=react-server"];
  run("db:init", ["pnpm", "db:init"], env);
  run("games:package", ["pnpm", "games:package"], env);
  run("seed", ["pnpm", "seed", "--sample"], env);

  const stamp = Date.now().toString(36);
  const creds: Creds = {
    owner: { email: `e2e-owner-${stamp}@example.test`, password: password(), name: "E2E Owner" },
    editor: { email: `e2e-editor-${stamp}@example.test`, password: password(), name: "E2E Editor" },
    probes: [1, 2].map((n) => ({ email: `e2e-probe${n}-${stamp}@example.test`, password: password(), name: `E2E Probe ${n}` })),
    newcomers: [1, 2].map((n) => ({ email: `e2e-newcomer${n}-${stamp}@example.test`, password: password(), name: `E2E Newcomer ${n}` })),
    db,
  };
  run("create e2e admins", [...tsx, "tests/e2e/support/create-admins.ts"], {
    ...env,
    E2E_MONGODB_DB: db,
    E2E_ADMIN_ACCOUNTS: JSON.stringify([
      { key: "owner", ...creds.owner, owner: true },
      { key: "editor", ...creds.editor, owner: false },
      ...creds.probes.map((a, i) => ({ key: `probe${i + 1}`, ...a, owner: false })),
      ...creds.newcomers.map((a, i) => ({ key: `newcomer${i + 1}`, ...a, owner: false })),
    ]),
  });

  const refreshed = await fetch(`${appUrl()}/api/cron/publish-scheduled`, { headers: { authorization: `Bearer ${env.CRON_SECRET}` } });
  if (!refreshed.ok) fail(`The site did not refresh its pages (HTTP ${refreshed.status}).${refreshed.status === 401 ? " The server that is already running was started with another CRON_SECRET: stop it and run the tests again." : ""}`);

  mkdirSync(AUTH_DIR, { recursive: true });
  writeFileSync(CREDS_FILE, JSON.stringify(creds, null, 2), { mode: 0o600 });
  console.log(`[e2e setup] ready: database "${db}", credentials in tests/e2e/.auth/creds.json`);
}
