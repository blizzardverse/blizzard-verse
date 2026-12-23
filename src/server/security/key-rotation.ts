import "server-only";
import type { Db, Filter, ObjectId } from "mongodb";
import { COLLECTION_NAMES } from "@/server/db/collections";
import { adminDb } from "@/server/db/client";
import type { AdminUserDoc } from "@/server/models/types";
import type { AuditLogChainDoc } from "./audit";
import { auditIpPurpose } from "./audit";
import { DEFAULT_PURPOSE, keyring, needsReencrypt, reencryptWith, type Keyring } from "./crypto";

/**
 * Re-encrypts data at rest under the active key (first entry of
 * DATA_ENCRYPTION_KEYS). Rotation procedure:
 *   1. prepend a new key:   DATA_ENCRYPTION_KEYS="k2:<new>,k1:<old>"  (deploy)
 *   2. run `pnpm security:rotate-keys` (scripts/security, stream D) → this function
 *   3. when it reports `remaining: 0`, drop k1 from the env (deploy).
 * Also upgrades the legacy SESSION_SECRET-derived format.
 *
 * Works in bounded batches ordered by _id, and every write is a compare-and-swap
 * on the old ciphertext, so it is resumable and safe to run concurrently with
 * the app (a value changed meanwhile is left alone and picked up next run).
 * Uses `adminDb()` (MONGODB_ADMIN_URI) — the runtime user is not meant to
 * rewrite audit entries.
 */
export interface RotationStats {
  target: "mfa" | "auditIp";
  scanned: number;
  rotated: number;
  failed: number;
  skippedConcurrent: number;
}

export interface RotationOptions {
  batchSize?: number;
  /** Stop after this many batches per target (bounded run); rerun to continue. */
  maxBatches?: number;
  dryRun?: boolean;
  database?: Db;
  ring?: Keyring;
  onProgress?: (s: RotationStats) => void;
}

/** A MongoDB "starts with" condition. The key id comes from our own configuration and is escaped anyway. */
function startsWith(prefix: string): { $regex: string } {
  return { $regex: `^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}` };
}

async function rotateField<T extends { _id: ObjectId }>(opts: {
  db: Db;
  collection: string;
  field: string;
  read: (doc: T) => string | null | undefined;
  purpose: (doc: T) => string;
  target: RotationStats["target"];
  ring: Keyring;
  batchSize: number;
  maxBatches: number;
  dryRun: boolean;
  onProgress?: (s: RotationStats) => void;
}): Promise<RotationStats> {
  const c = opts.db.collection<T>(opts.collection);
  const stats: RotationStats = { target: opts.target, scanned: 0, rotated: 0, failed: 0, skippedConcurrent: 0 };
  // Anything not already "v1:<activeKid>:" needs work.
  const current = startsWith(`v1:${opts.ring.active.kid}:`);
  let lastId: ObjectId | null = null;
  for (let batch = 0; batch < opts.maxBatches; batch++) {
    const filter: Record<string, unknown> = { [opts.field]: { $type: "string", $not: current } };
    if (lastId) filter._id = { $gt: lastId };
    const docs = await c
      .find(filter as Filter<T>, { projection: { _id: 1, [opts.field]: 1 } })
      .sort({ _id: 1 })
      .limit(opts.batchSize)
      .toArray();
    if (docs.length === 0) break;
    for (const raw of docs) {
      const doc = raw as T;
      stats.scanned++;
      lastId = doc._id;
      const old = opts.read(doc);
      if (!old || !needsReencrypt(opts.ring, old)) continue;
      let next: string;
      try {
        next = reencryptWith(opts.ring, old, opts.purpose(doc));
      } catch {
        stats.failed++;
        continue;
      }
      if (opts.dryRun) {
        stats.rotated++;
        continue;
      }
      const res = await c.updateOne({ _id: doc._id, [opts.field]: old } as Filter<T>, { $set: { [opts.field]: next } } as Record<string, unknown>);
      if (res.modifiedCount === 1) stats.rotated++;
      else stats.skippedConcurrent++;
    }
    opts.onProgress?.({ ...stats });
    if (docs.length < opts.batchSize) break;
  }
  return stats;
}

export async function rotateEncryptionKeys(options: RotationOptions = {}): Promise<{ activeKid: string; results: RotationStats[] }> {
  const database = options.database ?? (await adminDb());
  const ring = options.ring ?? keyring();
  const common = {
    db: database,
    ring,
    batchSize: Math.max(1, Math.min(options.batchSize ?? 200, 1000)),
    maxBatches: Math.max(1, options.maxBatches ?? 1000),
    dryRun: options.dryRun ?? false,
    onProgress: options.onProgress,
  };
  const mfa = await rotateField<AdminUserDoc>({
    ...common,
    collection: COLLECTION_NAMES.adminUsers,
    field: "mfa.secret",
    read: (d) => d.mfa?.secret,
    purpose: () => DEFAULT_PURPOSE, // services/auth/mfa.ts uses the default purpose
    target: "mfa",
  });
  const auditIp = await rotateField<AuditLogChainDoc>({
    ...common,
    collection: COLLECTION_NAMES.auditLogs,
    field: "ipEncrypted",
    read: (d) => d.ipEncrypted,
    purpose: (d) => auditIpPurpose(d._id),
    target: "auditIp",
  });
  return { activeKid: ring.active.kid, results: [mfa, auditIp] };
}

/** Count of values not yet under the active key (for the script's final check). */
export async function countStaleCiphertexts(database?: Db, ring: Keyring = keyring()): Promise<{ mfa: number; auditIp: number }> {
  const d = database ?? (await adminDb());
  const current = startsWith(`v1:${ring.active.kid}:`);
  const [mfa, auditIp] = await Promise.all([
    d.collection(COLLECTION_NAMES.adminUsers).countDocuments({ "mfa.secret": { $type: "string", $not: current } }),
    d.collection(COLLECTION_NAMES.auditLogs).countDocuments({ ipEncrypted: { $type: "string", $not: current } }),
  ]);
  return { mfa, auditIp };
}
