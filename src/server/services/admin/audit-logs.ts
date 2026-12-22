import "server-only";
import type { Filter } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { ApiError } from "@/server/http/errors";
import type { AuditLogDoc } from "@/server/models/types";
import { auditIpHash, auditIpPurpose } from "@/server/security/audit";
import { decryptSecret, safeEqual } from "@/server/security/crypto";
import { logger } from "@/server/logger";
import type { AuditLogDTO, PageResult } from "./dto";
import { assertCan, auditAdmin, escapeRegex, oid, pageResult, type AdminActor } from "./context";
import { auditQuerySchema } from "./schemas";

export function toAuditDTO(l: AuditLogDoc): AuditLogDTO {
  return {
    id: l._id.toHexString(),
    actorEmail: l.actorEmail ?? null,
    action: l.action,
    targetType: l.targetType ?? null,
    targetId: l.targetId ?? null,
    meta: l.meta,
    ipHash: l.ipHash ? l.ipHash.slice(0, 10) : null,
    ipRevealable: Boolean(l.ipEncrypted),
    createdAt: l.createdAt.toISOString(),
  };
}

export async function listAuditLogs(ctx: AdminActor, rawQuery: unknown): Promise<PageResult<AuditLogDTO>> {
  assertCan(ctx, "audit.read");
  const q = auditQuerySchema.parse(rawQuery);
  const filter: Filter<AuditLogDoc> = {};
  // Prefix match on action ("game." matches every game action) uses the {action, createdAt} index.
  if (q.action) filter.action = { $regex: `^${escapeRegex(q.action)}` };
  if (q.actor) filter.actorEmail = q.actor;
  if (q.targetType) filter.targetType = q.targetType;
  if (q.targetId) filter.targetId = q.targetId;
  if (q.from || q.to) {
    const range: { $gte?: Date; $lt?: Date } = {};
    if (q.from) range.$gte = new Date(`${q.from}T00:00:00.000Z`);
    if (q.to) range.$lt = new Date(new Date(`${q.to}T00:00:00.000Z`).getTime() + 86_400_000);
    filter.createdAt = range;
  }
  const c = await cols.auditLogs();
  const [docs, total] = await Promise.all([
    c.find(filter, { maxTimeMS: queryTimeout() }).sort({ createdAt: -1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).toArray(),
    c.countDocuments(filter, { maxTimeMS: queryTimeout() }),
  ]);
  return pageResult(docs.map(toAuditDTO), q.page, q.pageSize, total);
}

/** Audit history for one entity (e.g. a game's edit page). */
export async function auditForTarget(ctx: AdminActor, targetType: string, targetId: string, limit = 30): Promise<AuditLogDTO[]> {
  assertCan(ctx, "audit.read");
  const docs = await (await cols.auditLogs())
    .find({ targetType, targetId }, { maxTimeMS: queryTimeout() })
    .sort({ createdAt: -1 })
    .limit(Math.min(100, limit))
    .toArray();
  return docs.map(toAuditDTO);
}

export async function recentAudit(ctx: AdminActor, limit = 10): Promise<AuditLogDTO[]> {
  assertCan(ctx, "audit.read");
  const docs = await (await cols.auditLogs()).find({}, { maxTimeMS: queryTimeout() }).sort({ createdAt: -1 }).limit(Math.min(50, limit)).toArray();
  return docs.map(toAuditDTO);
}

/**
 * Reveals the client IP of one audit entry for an investigation. Requires
 * `audit.read` (privileged: only satisfied under an active JIT elevation,
 * enforced by adminRoute / assertCan via effective permissions). The reveal is
 * itself audited, and the decrypted IP is checked against the chained ipHash
 * so a swapped/forged ciphertext is detected instead of shown.
 */
export async function revealAuditIp(ctx: AdminActor, id: string): Promise<{ ip: string }> {
  assertCan(ctx, "audit.read");
  const _id = oid(id);
  const entry = await (await cols.auditLogs()).findOne({ _id }, { projection: { ipHash: 1, ipEncrypted: 1, action: 1 }, maxTimeMS: queryTimeout() });
  if (!entry) throw new ApiError("not_found", "Audit entry not found.");
  if (!entry.ipEncrypted || !entry.ipHash) throw new ApiError("not_found", "This entry has no recorded IP.");
  let ip: string;
  try {
    ip = decryptSecret(entry.ipEncrypted, auditIpPurpose(_id));
  } catch (err) {
    logger.error("audit_ip_decrypt_failed", { id, error: err });
    throw new ApiError("conflict", "The stored IP could not be decrypted (unknown key or tampered entry).");
  }
  if (!safeEqual(auditIpHash(ip), entry.ipHash)) {
    logger.error("audit_ip_integrity_failed", { id });
    throw new ApiError("conflict", "The stored IP does not match the entry's hash (possible tampering).");
  }
  await auditAdmin(ctx, "audit.ip_revealed", { type: "audit_log", id }, { action: entry.action });
  return { ip };
}
