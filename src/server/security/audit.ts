import "server-only";
import { MongoServerError, ObjectId, type Collection, type Db } from "mongodb";
import { COLLECTION_NAMES } from "@/server/db/collections";
import { db } from "@/server/db/client";
import { logger } from "@/server/logger";
import type { AuditLogDoc } from "@/server/models/types";
import { computeEntryHash, GENESIS_HASH, verifyChain, type ChainVerification } from "./audit-chain";
import { anonHash, encryptSecret } from "./crypto";

export interface AuditInput {
  actorId?: ObjectId | null;
  actorEmail?: string | null;
  action: string;
  targetType?: string;
  targetId?: string | ObjectId | null;
  meta?: Record<string, string | number | boolean | null>;
  ip?: string | null;
}

/** Stored shape: AuditLogDoc plus the chain sequence number (unique, partial index). */
export type AuditLogChainDoc = AuditLogDoc & { seq?: number };

/** AES-GCM purpose (AAD) for an entry's encrypted IP; binds the ciphertext to the entry id. */
export function auditIpPurpose(id: ObjectId | string): string {
  return `audit-ip:${typeof id === "string" ? id : id.toHexString()}`;
}

/** Keyed hash used to correlate an IP across entries without storing it in clear. */
export function auditIpHash(ip: string): string {
  return anonHash(`ip:${ip}`);
}

const MAX_ATTEMPTS = 25;
const g = globalThis as unknown as { __bvAuditIndex?: Promise<unknown> };

async function chainCollection(database?: Db): Promise<Collection<AuditLogChainDoc>> {
  const c = (database ?? (await db())).collection<AuditLogChainDoc>(COLLECTION_NAMES.auditLogs);
  // The unique sequence is what serializes concurrent writers (two writers that read the
  // same head both try seq+1; one gets E11000 and retries on the new head). Idempotent.
  g.__bvAuditIndex ??= c
    .createIndex({ seq: 1 }, { name: "seq_unique", unique: true, partialFilterExpression: { seq: { $gt: 0 } } })
    .catch((err: unknown) => {
      g.__bvAuditIndex = undefined;
      logger.error("audit_index_failed", { error: err });
    });
  await g.__bvAuditIndex;
  return c;
}

function isDuplicate(err: unknown): boolean {
  return err instanceof MongoServerError && err.code === 11000;
}

/**
 * Append-only, tamper-evident audit trail. Never pass secrets in meta.
 * The client IP is stored as `ipHash` (keyed hash) + `ipEncrypted`
 * (AES-256-GCM, purpose `audit-ip:<id>`). Each entry is linked into the hash
 * chain (see audit-chain.ts). Failures are logged, not thrown.
 */
export async function audit(input: AuditInput): Promise<void> {
  try {
    const c = await chainCollection();
    const _id = new ObjectId();
    const ip = input.ip?.trim() || null;
    const base = {
      _id,
      actorId: input.actorId ?? null,
      actorEmail: input.actorEmail ?? null,
      action: input.action,
      targetType: input.targetType ?? null,
      targetId: input.targetId ? String(input.targetId) : null,
      meta: input.meta ?? {},
      ipHash: ip ? auditIpHash(ip) : null,
      ipEncrypted: ip ? encryptSecret(ip, auditIpPurpose(_id)) : null,
      createdAt: new Date(),
    };
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const head = await c.findOne({ seq: { $gt: 0 } }, { sort: { seq: -1 }, projection: { seq: 1, hash: 1 } });
      const seq = (head?.seq ?? 0) + 1;
      const prevHash = head?.hash ?? GENESIS_HASH;
      const doc: AuditLogChainDoc = { ...base, seq, prevHash, hash: null };
      doc.hash = computeEntryHash(doc);
      try {
        await c.insertOne(doc);
        return;
      } catch (err) {
        if (!isDuplicate(err)) throw err;
        await new Promise((r) => setTimeout(r, Math.random() * Math.min(200, 5 * 2 ** attempt)));
      }
    }
    // Extreme contention: never lose the record; it is stored unchained and flagged.
    logger.error("audit_chain_contention", { action: input.action });
    await c.insertOne({ ...base, prevHash: null, hash: null, meta: { ...base.meta, _unchained: true } });
  } catch (err) {
    logger.error("audit_write_failed", { action: input.action, error: err });
  }
}

/**
 * Verifies the newest `limit` chained entries (plus the link to the entry before
 * them). Used by `pnpm security:verify-audit` (scripts/security/**, stream D).
 */
export async function verifyAuditChain(limit = 10_000, database?: Db): Promise<ChainVerification> {
  const c = await chainCollection(database);
  const n = Math.max(1, Math.min(limit, 1_000_000));
  const newest = await c
    .find({ seq: { $gt: 0 } }, { projection: { ipEncrypted: 0 } })
    .sort({ seq: -1 })
    .limit(n + 1)
    .toArray();
  newest.reverse();
  const full = newest.length <= n;
  const anchorDoc = full ? null : newest.shift();
  const anchor = full ? { hash: GENESIS_HASH, seq: 0 } : anchorDoc?.hash && typeof anchorDoc.seq === "number" ? { hash: anchorDoc.hash, seq: anchorDoc.seq } : undefined;
  // A full verification must start at seq 1 with the genesis link.
  return verifyChain(newest, anchor);
}
