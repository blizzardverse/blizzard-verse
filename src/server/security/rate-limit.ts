import "server-only";
import Redis, { type RedisOptions } from "ioredis";
import { env, type Env } from "@/config/env";
import { ApiError } from "@/server/http/errors";
import { logger } from "@/server/logger";

/**
 * Fixed-window rate limiting backed by Redis (shared across instances).
 * The in-memory driver exists only for local development and tests and is
 * rejected by env validation in production.
 *
 * Every limited endpoint has a named rule here so limits are reviewed in one
 * place. Identities are composed by the caller (ip hash, anon id hash,
 * admin user id, email hash) — see `limit()`.
 */
export const RULES = {
  "auth.login.ip": { limit: 20, windowSec: 15 * 60 },
  "auth.login.account": { limit: 8, windowSec: 15 * 60 },
  "auth.reset.ip": { limit: 5, windowSec: 60 * 60 },
  "auth.mfa": { limit: 10, windowSec: 10 * 60 },
  "auth.player.signup": { limit: 6, windowSec: 60 * 60 },
  "auth.player.ip": { limit: 40, windowSec: 15 * 60 },
  "auth.player.account": { limit: 12, windowSec: 15 * 60 },
  "player.save": { limit: 400, windowSec: 10 * 60 },
  "player.read": { limit: 120, windowSec: 60 },
  "public.search": { limit: 60, windowSec: 60 },
  "public.read": { limit: 300, windowSec: 60 },
  "public.track": { limit: 240, windowSec: 60 },
  "public.rating": { limit: 10, windowSec: 60 * 60 },
  "public.report": { limit: 5, windowSec: 60 * 60 },
  "public.score.session": { limit: 60, windowSec: 60 * 60 },
  "public.score.submit": { limit: 30, windowSec: 60 * 60 },
  "public.achievement": { limit: 60, windowSec: 60 * 60 },
  "admin.mutation": { limit: 300, windowSec: 60 },
  "admin.upload": { limit: 30, windowSec: 60 * 60 },
} as const satisfies Record<string, { limit: number; windowSec: number }>;

export type RuleName = keyof typeof RULES;

export interface LimitResult {
  ok: boolean;
  limit: number;
  remaining: number;
  retryAfterSec: number;
}

interface Driver {
  hit(key: string, windowSec: number): Promise<{ count: number; ttlMs: number }>;
  reset(key: string): Promise<void>;
}

const LUA = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local t = redis.call('PTTL', KEYS[1])
return {c, t}
`;

class RedisDriver implements Driver {
  constructor(private readonly redis: Redis) {}
  async hit(key: string, windowSec: number) {
    const res = await this.redis.eval(LUA, 1, key, String(windowSec * 1000));
    if (!Array.isArray(res)) throw new Error("Unexpected redis response");
    return { count: Number(res[0]), ttlMs: Math.max(0, Number(res[1])) };
  }
  async reset(key: string) {
    await this.redis.del(key);
  }
}

class MemoryDriver implements Driver {
  private store = new Map<string, { count: number; resetAt: number }>();
  async hit(key: string, windowSec: number) {
    const now = Date.now();
    let entry = this.store.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowSec * 1000 };
      this.store.set(key, entry);
    }
    entry.count += 1;
    if (this.store.size > 50_000) {
      for (const [k, v] of this.store) if (v.resetAt <= now) this.store.delete(k);
    }
    return { count: entry.count, ttlMs: entry.resetAt - now };
  }
  async reset(key: string) {
    this.store.delete(key);
  }
}

const g = globalThis as unknown as { __bvRateDriver?: Driver; __bvRedis?: Redis };

/**
 * Redis connection options. rediss:// (required in production) enables TLS with
 * certificate verification (never `rejectUnauthorized:false`) and TLS >= 1.2;
 * REDIS_TLS_CA adds a private CA. REDIS_USERNAME/REDIS_PASSWORD select an ACL
 * user (least privilege: only the commands rate limiting and detection need)
 * and override credentials embedded in the URL.
 */
export function redisOptions(e: Pick<Env, "REDIS_URL" | "REDIS_TLS_CA" | "REDIS_USERNAME" | "REDIS_PASSWORD">): RedisOptions {
  const opts: RedisOptions = { maxRetriesPerRequest: 2, enableOfflineQueue: true, lazyConnect: false };
  if (e.REDIS_URL?.startsWith("rediss://")) {
    const host = new URL(e.REDIS_URL).hostname;
    const ca = e.REDIS_TLS_CA ? (e.REDIS_TLS_CA.trim().startsWith("-----BEGIN") ? e.REDIS_TLS_CA : Buffer.from(e.REDIS_TLS_CA, "base64").toString("utf8")) : undefined;
    opts.tls = { rejectUnauthorized: true, minVersion: "TLSv1.2", servername: host, ...(ca ? { ca } : {}) };
  }
  if (e.REDIS_USERNAME) opts.username = e.REDIS_USERNAME;
  if (e.REDIS_PASSWORD) opts.password = e.REDIS_PASSWORD;
  return opts;
}

export function redisClient(): Redis | null {
  const e = env();
  if (!e.REDIS_URL) return null;
  g.__bvRedis ??= new Redis(e.REDIS_URL, redisOptions(e));
  return g.__bvRedis;
}

function driver(): Driver {
  if (g.__bvRateDriver) return g.__bvRateDriver;
  const e = env();
  if (e.RATE_LIMIT_DRIVER === "redis") {
    const r = redisClient();
    if (!r) throw new Error("REDIS_URL missing");
    g.__bvRateDriver = new RedisDriver(r);
  } else {
    g.__bvRateDriver = new MemoryDriver();
  }
  return g.__bvRateDriver;
}

export async function limit(rule: RuleName, identity: string): Promise<LimitResult> {
  const { limit: max, windowSec } = RULES[rule];
  const key = `bv:rl:${rule}:${identity}`;
  try {
    const { count, ttlMs } = await driver().hit(key, windowSec);
    return {
      ok: count <= max,
      limit: max,
      remaining: Math.max(0, max - count),
      retryAfterSec: Math.max(1, Math.ceil(ttlMs / 1000)),
    };
  } catch (err) {
    // Fail closed for auth (brute force), open for public reads so a Redis
    // outage doesn't take the site down. Both are logged.
    logger.error("rate_limit_store_error", { rule, error: err instanceof Error ? err.message : "unknown" });
    const failClosed = rule.startsWith("auth.") || rule.startsWith("admin.");
    return { ok: !failClosed, limit: max, remaining: 0, retryAfterSec: 30 };
  }
}

/** Throws ApiError(429) with Retry-After when exceeded. */
export async function enforce(rule: RuleName, identity: string): Promise<LimitResult> {
  const res = await limit(rule, identity);
  if (!res.ok) throw new ApiError("rate_limited", "Too many requests. Please slow down and try again shortly.", undefined, res.retryAfterSec);
  return res;
}

export async function resetLimit(rule: RuleName, identity: string): Promise<void> {
  await driver().reset(`bv:rl:${rule}:${identity}`);
}
