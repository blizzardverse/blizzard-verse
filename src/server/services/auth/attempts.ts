import "server-only";
import { env } from "@/config/env";
import { ApiError } from "@/server/http/errors";
import { logger } from "@/server/logger";
import { sanitizeErrorMessage } from "@/server/security/dlp";
import { recordSecurityEvent } from "@/server/security/detection";
import { redisClient } from "@/server/security/rate-limit";
import { backoffDelayMs, shouldReportStuffing, STUFFING_WINDOW_MS } from "./attempts-rules";

export { backoffDelayMs, shouldReportStuffing } from "./attempts-rules";

/**
 * Brute-force controls on top of the fixed-window rate limits:
 *  - per-account exponential backoff: after n consecutive failures the next
 *    attempt is refused until 2^n × 250 ms (max 8 s) have passed. Keyed by the
 *    email hash, so unknown accounts behave identically (no enumeration).
 *  - credential-stuffing detector: counts distinct email hashes tried from one
 *    ipHash within 10 minutes and reports `auth.credential_stuffing` to the
 *    detection engine (which decides on blocking).
 * Stored in Redis (shared across instances); in-memory only for local dev.
 */
const BACKOFF_TTL_MS = 60 * 60 * 1000;

interface BackoffState {
  n: number;
  until: number;
}

const g = globalThis as unknown as { __bvBackoff?: Map<string, { v: BackoffState; exp: number }>; __bvStuffing?: Map<string, { set: Set<string>; exp: number }> };

function redisEnabled(): boolean {
  return env().RATE_LIMIT_DRIVER === "redis" && redisClient() !== null;
}

async function readBackoff(id: string): Promise<BackoffState | null> {
  const key = `bv:bo:${id}`;
  if (redisEnabled()) {
    const raw = await redisClient()?.get(key);
    if (!raw) return null;
    try {
      const v = JSON.parse(raw) as unknown;
      if (typeof v === "object" && v !== null && typeof (v as BackoffState).n === "number" && typeof (v as BackoffState).until === "number") return v as BackoffState;
    } catch {
      return null;
    }
    return null;
  }
  const m = (g.__bvBackoff ??= new Map());
  const e = m.get(key);
  if (!e || e.exp <= Date.now()) return null;
  return e.v;
}

async function writeBackoff(id: string, v: BackoffState | null): Promise<void> {
  const key = `bv:bo:${id}`;
  if (redisEnabled()) {
    const r = redisClient();
    if (!r) return;
    if (v) await r.set(key, JSON.stringify(v), "PX", BACKOFF_TTL_MS);
    else await r.del(key);
    return;
  }
  const m = (g.__bvBackoff ??= new Map());
  if (v) m.set(key, { v, exp: Date.now() + BACKOFF_TTL_MS });
  else m.delete(key);
  if (m.size > 20_000) for (const [k, e] of m) if (e.exp <= Date.now()) m.delete(k);
}

/** Throws 429 while the account is in its backoff window. Fails closed if the store is down. */
export async function assertNoBackoff(accountId: string): Promise<void> {
  let state: BackoffState | null;
  try {
    state = await readBackoff(accountId);
  } catch (err) {
    logger.error("backoff_store_error", { error: err instanceof Error ? sanitizeErrorMessage(err.message) : "unknown" });
    throw new ApiError("rate_limited", "Too many attempts. Please wait and try again.", undefined, 30);
  }
  const wait = state ? state.until - Date.now() : 0;
  if (wait > 0) throw new ApiError("rate_limited", "Too many attempts. Please wait a moment and try again.", undefined, Math.max(1, Math.ceil(wait / 1000)));
}

export async function recordFailure(accountId: string): Promise<number> {
  try {
    const prev = await readBackoff(accountId);
    const n = (prev?.n ?? 0) + 1;
    await writeBackoff(accountId, { n, until: Date.now() + backoffDelayMs(n) });
    return n;
  } catch (err) {
    logger.error("backoff_store_error", { error: err instanceof Error ? sanitizeErrorMessage(err.message) : "unknown" });
    return 0;
  }
}

export async function clearFailures(accountId: string): Promise<void> {
  await writeBackoff(accountId, null).catch(() => undefined);
}

/** Tracks distinct accounts tried from one ipHash; reports suspected credential stuffing. Never throws. */
export async function trackCredentialAttempt(ipHash: string, emailHash: string): Promise<void> {
  try {
    let distinct: number;
    const key = `bv:cs:${ipHash}`;
    if (redisEnabled()) {
      const r = redisClient();
      if (!r) return;
      const res = await r.multi().sadd(key, emailHash).pexpire(key, STUFFING_WINDOW_MS, "NX").scard(key).exec();
      const last = res?.[2]?.[1];
      distinct = typeof last === "number" ? last : 0;
    } else {
      const m = (g.__bvStuffing ??= new Map());
      let e = m.get(key);
      if (!e || e.exp <= Date.now()) {
        e = { set: new Set(), exp: Date.now() + STUFFING_WINDOW_MS };
        m.set(key, e);
      }
      e.set.add(emailHash);
      distinct = e.set.size;
    }
    if (shouldReportStuffing(distinct)) {
      void recordSecurityEvent({ type: "auth.credential_stuffing", severity: distinct >= 40 ? "high" : "medium", ipHash, meta: { distinctAccounts: distinct, windowMinutes: STUFFING_WINDOW_MS / 60000 } });
    }
  } catch (err) {
    logger.error("stuffing_tracker_error", { error: err instanceof Error ? sanitizeErrorMessage(err.message) : "unknown" });
  }
}
