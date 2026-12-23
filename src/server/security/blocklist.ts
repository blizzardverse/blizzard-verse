import "server-only";
import { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { ApiError } from "@/server/http/errors";
import { logger } from "@/server/logger";
import type { IpBlockDoc } from "@/server/models/types";
import { BLOCK_HISTORY_DAYS, blockDurationMinutes } from "./detection/rules";
import { KEYS } from "./detection/policy";
import { detectionStore } from "./detection/store";

/**
 * IP blocklist keyed by the same keyed hash requestMeta() computes
 * (anonHash("ip:" + ip)) — raw IPs are never stored. Lookups go
 * memory (5 s) → Redis flag → MongoDB, and fail open: blocking is a
 * defense-in-depth layer and must not take the site down with the DB.
 */

const LOCAL_MS = 5_000;
const NEGATIVE_MS = 60_000;
const LOCAL_MAX = 10_000;
const local = new Map<string, { blocked: boolean; until: number }>();

export const BLOCKED_MESSAGE = "Access denied.";

function remember(ipHash: string, blocked: boolean, now: number): void {
  if (local.size >= LOCAL_MAX) {
    for (const [k, v] of local) if (v.until <= now) local.delete(k);
    if (local.size >= LOCAL_MAX) local.clear();
  }
  local.set(ipHash, { blocked, until: now + LOCAL_MS });
}

export async function isBlocked(ipHash: string): Promise<boolean> {
  if (!ipHash) return false;
  const now = Date.now();
  const mem = local.get(ipHash);
  if (mem && mem.until > now) return mem.blocked;
  const store = detectionStore();
  const flag = await store.getFlag(KEYS.block(ipHash), now);
  if (flag === "1" || flag === "0") {
    remember(ipHash, flag === "1", now);
    return flag === "1";
  }
  const doc = await (await cols.ipBlocks()).findOne({ ipHash, expiresAt: { $gt: new Date(now) } }, { projection: { expiresAt: 1 }, maxTimeMS: queryTimeout() });
  const blocked = !!doc;
  const ttl = doc ? doc.expiresAt.getTime() - now : NEGATIVE_MS;
  await store.setFlag(KEYS.block(ipHash), blocked ? "1" : "0", Math.max(1000, ttl), now);
  remember(ipHash, blocked, now);
  return blocked;
}

/** Throws a generic 403 for blocked IP hashes. Never throws for lookup failures (fail open, logged). */
export async function assertNotBlocked(ipHash: string): Promise<void> {
  let blocked = false;
  try {
    blocked = await isBlocked(ipHash);
  } catch (err) {
    logger.error("blocklist_lookup_failed", { error: err instanceof Error ? err.message : "unknown" });
    remember(ipHash, false, Date.now()); // while the stores are down, wait for them once in a while, not on every request
    return;
  }
  if (blocked) throw new ApiError("forbidden", BLOCKED_MESSAGE);
}

/** Number of automatic blocks of this IP hash in the last BLOCK_HISTORY_DAYS (drives escalation). */
export async function priorAutoBlocks(ipHash: string, now = new Date()): Promise<number> {
  return (await cols.securityEvents()).countDocuments(
    { type: "ip.blocked", ipHash, "meta.source": "auto", createdAt: { $gte: new Date(now.getTime() - BLOCK_HISTORY_DAYS * 86400_000) } },
    { limit: 10, maxTimeMS: queryTimeout() },
  );
}

export async function activeBlock(ipHash: string, now = new Date()): Promise<IpBlockDoc | null> {
  return (await cols.ipBlocks()).findOne({ ipHash, expiresAt: { $gt: now } }, { maxTimeMS: queryTimeout() });
}

export interface BlockInput {
  ipHash: string;
  minutes: number;
  reason: string;
  source: IpBlockDoc["source"];
  by?: ObjectId | null;
}

/** Create or extend a block (never shortens an existing longer block). */
export async function blockIpHash(input: BlockInput, now = new Date()): Promise<IpBlockDoc> {
  const expiresAt = new Date(now.getTime() + input.minutes * 60_000);
  const c = await cols.ipBlocks();
  const existing = await c.findOne({ ipHash: input.ipHash }, { maxTimeMS: queryTimeout() });
  const keepExisting = existing && existing.expiresAt.getTime() > expiresAt.getTime();
  const doc: IpBlockDoc = {
    _id: existing?._id ?? new ObjectId(),
    ipHash: input.ipHash,
    reason: input.reason.slice(0, 300),
    source: input.source,
    createdBy: input.by ?? null,
    createdAt: now,
    expiresAt: keepExisting ? existing.expiresAt : expiresAt,
  };
  await c.updateOne(
    { ipHash: input.ipHash },
    { $set: { reason: doc.reason, source: doc.source, createdBy: doc.createdBy, createdAt: doc.createdAt, expiresAt: doc.expiresAt }, $setOnInsert: { _id: doc._id } },
    { upsert: true },
  );
  local.delete(input.ipHash);
  await detectionStore().setFlag(KEYS.block(input.ipHash), "1", doc.expiresAt.getTime() - now.getTime(), now.getTime());
  return doc;
}

export async function unblockIpHash(ipHash: string): Promise<boolean> {
  const res = await (await cols.ipBlocks()).deleteOne({ ipHash });
  local.delete(ipHash);
  await detectionStore().setFlag(KEYS.block(ipHash), "0", NEGATIVE_MS, Date.now());
  return res.deletedCount > 0;
}

export { blockDurationMinutes };
