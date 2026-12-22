import { createHash } from "node:crypto";

/**
 * Tamper-evident hash chain for the audit log (pure functions, unit-tested).
 *
 *   hash_n = sha256(prevHash_n + canonicalJson(entry_n without `hash` and `ipEncrypted`))
 *   prevHash_n = hash_{n-1}, seq_n = seq_{n-1} + 1, first prevHash = GENESIS
 *
 * `ipEncrypted` is excluded so key rotation can re-encrypt it without breaking
 * the chain; it is bound to its entry instead by AES-GCM associated data
 * (`audit-ip:<entry id>`) and checked against the chained `ipHash` on reveal.
 *
 * What the chain detects: edits of any chained field, deletion or insertion in
 * the middle (link break / sequence gap), reordering. Truncation of the newest
 * entries is only detectable against an externally anchored head (the verify
 * script prints the head hash; ship it to the log drain periodically).
 */
export const GENESIS_HASH = "0".repeat(64);

export interface ChainableEntry {
  _id: { toHexString(): string } | string;
  seq?: number | null;
  actorId?: { toHexString(): string } | string | null;
  actorEmail?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  meta: Record<string, string | number | boolean | null>;
  ipHash?: string | null;
  ipEncrypted?: string | null;
  prevHash?: string | null;
  hash?: string | null;
  createdAt: Date;
}

function normalize(v: unknown): unknown {
  if (v === undefined) return null;
  if (v === null || typeof v === "string" || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : String(v);
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object" && "toHexString" in v && typeof v.toHexString === "function") {
    const hex: unknown = v.toHexString();
    return typeof hex === "string" ? hex : null;
  }
  if (Array.isArray(v)) return v.map(normalize);
  if (typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) out[k] = normalize((v as Record<string, unknown>)[k]);
    return out;
  }
  return String(v);
}

/** Deterministic JSON: sorted keys, ISO dates, ObjectIds as hex, undefined → null. */
export function canonicalJson(v: unknown): string {
  return JSON.stringify(normalize(v));
}

/** The fields covered by the hash (everything except `hash` and `ipEncrypted`). */
export function chainPayload(e: ChainableEntry): Record<string, unknown> {
  return {
    _id: e._id,
    seq: e.seq ?? null,
    actorId: e.actorId ?? null,
    actorEmail: e.actorEmail ?? null,
    action: e.action,
    targetType: e.targetType ?? null,
    targetId: e.targetId ?? null,
    meta: e.meta ?? {},
    ipHash: e.ipHash ?? null,
    prevHash: e.prevHash ?? null,
    createdAt: e.createdAt,
  };
}

export function computeEntryHash(e: ChainableEntry): string {
  return createHash("sha256")
    .update(e.prevHash ?? "")
    .update(canonicalJson(chainPayload(e)))
    .digest("hex");
}

export type ChainIssueKind = "missing_hash" | "hash_mismatch" | "broken_link" | "seq_gap";

export interface ChainIssue {
  kind: ChainIssueKind;
  seq: number | null;
  id: string;
}

export interface ChainVerification {
  ok: boolean;
  checked: number;
  firstSeq: number | null;
  headSeq: number | null;
  headHash: string | null;
  issues: ChainIssue[];
}

function idOf(e: ChainableEntry): string {
  return typeof e._id === "string" ? e._id : e._id.toHexString();
}

/**
 * Verifies entries sorted by ascending `seq`. When `anchor` (the entry just
 * before the first one, or GENESIS for a full verification) is given, the
 * first entry's link is checked against it too.
 */
export function verifyChain(entries: readonly ChainableEntry[], anchor?: { hash: string; seq: number }): ChainVerification {
  const issues: ChainIssue[] = [];
  let prev: { hash: string | null; seq: number | null } | null = anchor ? { hash: anchor.hash, seq: anchor.seq } : null;
  for (const e of entries) {
    const seq = typeof e.seq === "number" ? e.seq : null;
    const id = idOf(e);
    if (!e.hash) issues.push({ kind: "missing_hash", seq, id });
    else if (computeEntryHash(e) !== e.hash) issues.push({ kind: "hash_mismatch", seq, id });
    if (prev) {
      if ((e.prevHash ?? null) !== prev.hash) issues.push({ kind: "broken_link", seq, id });
      if (seq === null || prev.seq === null || seq !== prev.seq + 1) issues.push({ kind: "seq_gap", seq, id });
    }
    prev = { hash: e.hash ?? null, seq };
  }
  const last = entries[entries.length - 1];
  const first = entries[0];
  return {
    ok: issues.length === 0,
    checked: entries.length,
    firstSeq: typeof first?.seq === "number" ? first.seq : null,
    headSeq: typeof last?.seq === "number" ? last.seq : null,
    headHash: last?.hash ?? null,
    issues,
  };
}
