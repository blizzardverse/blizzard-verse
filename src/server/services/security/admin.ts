import "server-only";
import type { Filter, ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { ApiError } from "@/server/http/errors";
import type { IpBlockDoc, SecurityEventDoc, SecuritySeverity } from "@/server/models/types";
import { activeBlock, blockIpHash, unblockIpHash } from "@/server/security/blocklist";
import { anonHash } from "@/server/security/crypto";
import { alertsCol, type AlertRecord } from "@/server/security/detection/alerts";
import { detectionEnv, detectionEnvErrors } from "@/server/security/detection/config";
import { recordSecurityEvent } from "@/server/security/detection/engine";
import { setLockdown } from "@/server/security/detection/lockdown";
import { ADMIN_COMPROMISE_RULE, ruleById, ruleTable } from "@/server/security/detection/rules";
import { detectionSettings } from "@/server/security/detection/state";
import { assertCan, auditAdmin, oid, type AdminActor } from "@/server/services/admin/context";
import type { AdminRefDTO, AlertDetailDTO, EventFilterDTO, IpBlockDTO, LockdownDTO, PagedDTO, SecurityAlertDTO, SecurityCountersDTO, SecurityEventDTO, SecurityOverviewDTO } from "./dto";
import {
  EVENT_WINDOWS,
  alertActionSchema,
  alertsQuerySchema,
  blockCreateSchema,
  blocksQuerySchema,
  eventsQuerySchema,
  killSwitchSchema,
  lockdownSchema,
} from "./schemas";

const PERM = "security.manage" as const;
const PAGE_SIZE = 25;
const SEVERITIES: SecuritySeverity[] = ["info", "low", "medium", "high", "critical"];

function iso(d: Date | null | undefined): string | null {
  return d ? d.toISOString() : null;
}

function paged<T>(items: T[], page: number, total: number, pageSize = PAGE_SIZE): PagedDTO<T> {
  return { items, page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

/** Batch-resolve admin ids to name/email (internal UI only; never sent in notifications). */
async function adminRefs(ids: (ObjectId | null | undefined)[]): Promise<Map<string, AdminRefDTO>> {
  const unique = [...new Map(ids.filter((i): i is ObjectId => !!i).map((i) => [i.toHexString(), i])).values()].slice(0, 200);
  const out = new Map<string, AdminRefDTO>();
  if (!unique.length) return out;
  const users = await (await cols.adminUsers()).find({ _id: { $in: unique } }, { projection: { name: 1, email: 1 }, maxTimeMS: queryTimeout() }).toArray();
  for (const id of unique) {
    const u = users.find((x) => x._id.equals(id));
    out.set(id.toHexString(), { id: id.toHexString(), name: u?.name ?? null, email: u?.email ?? null });
  }
  return out;
}

function ref(map: Map<string, AdminRefDTO>, id: ObjectId | null | undefined): AdminRefDTO | null {
  return id ? (map.get(id.toHexString()) ?? { id: id.toHexString(), name: null, email: null }) : null;
}

function ruleTitle(id: string): string {
  if (id === ADMIN_COMPROMISE_RULE.id) return ADMIN_COMPROMISE_RULE.title;
  return ruleById(id)?.title ?? id;
}

function toAlertDTO(a: AlertRecord, refs: Map<string, AdminRefDTO>): SecurityAlertDTO {
  return {
    id: a._id.toHexString(),
    rule: a.rule,
    ruleTitle: ruleTitle(a.rule),
    severity: a.severity,
    summary: a.summary,
    status: a.status,
    count: a.count,
    ipHash: a.ipHash ?? null,
    actor: ref(refs, a.actorId),
    firstSeenAt: a.firstSeenAt.toISOString(),
    lastSeenAt: a.lastSeenAt.toISOString(),
    actionsTaken: a.actionsTaken ?? [],
    notified: a.notified ?? { webhook: false, email: false },
    acknowledgedBy: ref(refs, a.acknowledgedBy),
    acknowledgedAt: iso(a.acknowledgedAt),
    resolvedBy: ref(refs, a.resolvedBy),
    resolvedAt: iso(a.resolvedAt),
    note: a.note ?? null,
  };
}

function toEventDTO(e: SecurityEventDoc, refs: Map<string, AdminRefDTO>): SecurityEventDTO {
  return { id: e._id.toHexString(), type: e.type, severity: e.severity, ipHash: e.ipHash ?? null, actor: ref(refs, e.actorId), meta: e.meta ?? {}, createdAt: e.createdAt.toISOString() };
}

function toBlockDTO(b: IpBlockDoc, refs: Map<string, AdminRefDTO>): IpBlockDTO {
  return { id: b._id.toHexString(), ipHash: b.ipHash, reason: b.reason, source: b.source, createdBy: ref(refs, b.createdBy), createdAt: b.createdAt.toISOString(), expiresAt: b.expiresAt.toISOString() };
}

/* ------------------------------- Overview ------------------------------- */

export async function securityCounters(now = new Date(), windowHours = 24): Promise<SecurityCountersDTO> {
  const since = new Date(now.getTime() - windowHours * 3600_000);
  // Bounded: grouped by (type, severity) → at most ~30 × 5 rows; served by the createdAt index.
  const rows = await (await cols.securityEvents())
    .aggregate<{ _id: { type: string; severity: SecuritySeverity }; n: number }>(
      [{ $match: { createdAt: { $gte: since } } }, { $group: { _id: { type: "$type", severity: "$severity" }, n: { $sum: 1 } } }, { $limit: 500 }],
      { maxTimeMS: queryTimeout() },
    )
    .toArray();
  const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, 0])) as Record<SecuritySeverity, number>;
  const byType = new Map<string, number>();
  let total = 0;
  for (const r of rows) {
    total += r.n;
    if (r._id.severity in bySeverity) bySeverity[r._id.severity] += r.n;
    byType.set(r._id.type, (byType.get(r._id.type) ?? 0) + r.n);
  }
  const topTypes = [...byType.entries()].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count).slice(0, 10);
  const [openAlerts, activeBlocks] = await Promise.all([
    (await alertsCol()).countDocuments({ status: { $in: ["open", "acknowledged"] } }, { maxTimeMS: queryTimeout(), limit: 10_000 }),
    (await cols.ipBlocks()).countDocuments({ expiresAt: { $gt: now } }, { maxTimeMS: queryTimeout(), limit: 100_000 }),
  ]);
  return { windowHours, total, bySeverity, topTypes, openAlerts, activeBlocks };
}

async function lockdownDTO(): Promise<{ lockdown: LockdownDTO; autoResponse: SecurityOverviewDTO["autoResponse"] }> {
  const s = await detectionSettings({ fresh: true });
  const refs = await adminRefs([s.lockdown.by]);
  return {
    lockdown: { enabled: s.lockdown.enabled, reason: s.lockdown.reason, since: iso(s.lockdown.since), by: ref(refs, s.lockdown.by) },
    autoResponse: s.autoResponse,
  };
}

export async function getSecurityOverview(ctx: AdminActor): Promise<SecurityOverviewDTO> {
  assertCan(ctx, PERM);
  const denv = detectionEnv();
  const [counters, ld] = await Promise.all([securityCounters(), lockdownDTO()]);
  return {
    counters,
    lockdown: ld.lockdown,
    autoResponse: ld.autoResponse,
    notifications: { webhookConfigured: !!denv.ALERT_WEBHOOK_URL, emailConfigured: !!denv.SECURITY_ALERT_EMAIL, misconfigured: detectionEnvErrors() },
    rules: ruleTable(),
    retentionDays: denv.SECURITY_EVENT_RETENTION_DAYS,
  };
}

/* -------------------------------- Alerts -------------------------------- */

export async function listAlerts(ctx: AdminActor, raw: unknown): Promise<PagedDTO<SecurityAlertDTO>> {
  assertCan(ctx, PERM);
  const q = alertsQuerySchema.parse(raw);
  const filter: Filter<AlertRecord> = {};
  if (q.status === "active") filter.status = { $in: ["open", "acknowledged"] };
  else if (q.status !== "all") filter.status = q.status;
  if (q.severity) filter.severity = q.severity;
  const c = await alertsCol();
  const [docs, total] = await Promise.all([
    c.find(filter, { sort: { lastSeenAt: -1 }, skip: (q.page - 1) * PAGE_SIZE, limit: PAGE_SIZE, maxTimeMS: queryTimeout() }).toArray(),
    c.countDocuments(filter, { maxTimeMS: queryTimeout(), limit: 100_000 }),
  ]);
  const refs = await adminRefs(docs.flatMap((d) => [d.actorId, d.resolvedBy, d.acknowledgedBy]));
  return paged(docs.map((d) => toAlertDTO(d, refs)), q.page, total);
}

export async function getAlertDetail(ctx: AdminActor, id: string): Promise<AlertDetailDTO> {
  assertCan(ctx, PERM);
  const doc = await (await alertsCol()).findOne({ _id: oid(id) }, { maxTimeMS: queryTimeout() });
  if (!doc) throw new ApiError("not_found", "Alert not found.");
  const rule = ruleById(doc.rule);
  const windowMs = (rule?.windowSec ?? 3600) * 1000;
  const or: Filter<SecurityEventDoc>[] = [];
  if (doc.ipHash) or.push({ ipHash: doc.ipHash });
  if (doc.actorId) or.push({ actorId: doc.actorId });
  const related = or.length
    ? await (await cols.securityEvents())
        .find(
          { $or: or, createdAt: { $gte: new Date(doc.firstSeenAt.getTime() - windowMs), $lte: new Date(doc.lastSeenAt.getTime() + 60_000) } },
          { sort: { createdAt: -1 }, limit: 50, maxTimeMS: queryTimeout() },
        )
        .toArray()
    : [];
  const refs = await adminRefs([doc.actorId, doc.resolvedBy, doc.acknowledgedBy, ...related.map((r) => r.actorId)]);
  return { alert: toAlertDTO(doc, refs), related: related.map((r) => toEventDTO(r, refs)) };
}

export async function actOnAlert(ctx: AdminActor, id: string, raw: unknown): Promise<SecurityAlertDTO> {
  assertCan(ctx, PERM);
  const input = alertActionSchema.parse(raw);
  const _id = oid(id);
  const c = await alertsCol();
  const before = await c.findOne({ _id }, { maxTimeMS: queryTimeout() });
  if (!before) throw new ApiError("not_found", "Alert not found.");
  const now = new Date();
  const note = input.note ? input.note : (before.note ?? null);
  if (input.action === "acknowledge") {
    if (before.status === "resolved") throw new ApiError("conflict", "Reopen the alert before acknowledging it.");
    await c.updateOne({ _id }, { $set: { status: "acknowledged", acknowledgedBy: ctx.user._id, acknowledgedAt: now, note } });
  } else if (input.action === "resolve") {
    await c.updateOne({ _id }, { $set: { status: "resolved", resolvedBy: ctx.user._id, resolvedAt: now, note } });
  } else {
    if (before.status !== "resolved") throw new ApiError("conflict", "Only resolved alerts can be reopened.");
    // A newer open alert for the same rule+subject may exist; reopening would create a duplicate.
    const dup = await c.findOne({ _id: { $ne: _id }, rule: before.rule, subject: before.subject, status: { $in: ["open", "acknowledged"] } }, { projection: { _id: 1 } });
    if (dup) throw new ApiError("conflict", "A newer alert for the same rule and subject is already open.");
    await c.updateOne({ _id }, { $set: { status: "open", resolvedBy: null, resolvedAt: null, note } });
  }
  await auditAdmin(ctx, `security.alert.${input.action}`, { type: "security_alert", id: _id }, { rule: before.rule, from: before.status, note: input.note ? input.note.slice(0, 300) : null });
  const after = await c.findOne({ _id });
  if (!after) throw new ApiError("not_found", "Alert not found.");
  const refs = await adminRefs([after.actorId, after.resolvedBy, after.acknowledgedBy]);
  return toAlertDTO(after, refs);
}

/* -------------------------------- Events -------------------------------- */

export async function listEvents(ctx: AdminActor, raw: unknown): Promise<PagedDTO<SecurityEventDTO> & { filter: EventFilterDTO }> {
  assertCan(ctx, PERM);
  const q = eventsQuerySchema.parse(raw);
  const since = new Date(Date.now() - EVENT_WINDOWS[q.window] * 3600_000);
  const filter: Filter<SecurityEventDoc> = { createdAt: { $gte: since } };
  if (q.type) filter.type = q.type;
  if (q.severity) filter.severity = { $in: SEVERITIES.slice(SEVERITIES.indexOf(q.severity)) };
  if (q.ipHash) filter.ipHash = q.ipHash;
  const c = await cols.securityEvents();
  const [docs, total] = await Promise.all([
    c.find(filter, { sort: { createdAt: -1 }, skip: (q.page - 1) * PAGE_SIZE, limit: PAGE_SIZE, maxTimeMS: queryTimeout() }).toArray(),
    c.countDocuments(filter, { maxTimeMS: queryTimeout(), limit: 10_000 }),
  ]);
  const refs = await adminRefs(docs.map((d) => d.actorId));
  return { ...paged(docs.map((d) => toEventDTO(d, refs)), q.page, total), filter: { type: q.type ?? null, severity: q.severity ?? null, window: q.window, ipHash: q.ipHash ?? null } };
}

/* --------------------------------- Blocks -------------------------------- */

export async function listBlocks(ctx: AdminActor, raw: unknown): Promise<PagedDTO<IpBlockDTO>> {
  assertCan(ctx, PERM);
  const q = blocksQuerySchema.parse(raw);
  const filter: Filter<IpBlockDoc> = { expiresAt: { $gt: new Date() } };
  const c = await cols.ipBlocks();
  const [docs, total] = await Promise.all([
    c.find(filter, { sort: { createdAt: -1 }, skip: (q.page - 1) * PAGE_SIZE, limit: PAGE_SIZE, maxTimeMS: queryTimeout() }).toArray(),
    c.countDocuments(filter, { maxTimeMS: queryTimeout(), limit: 100_000 }),
  ]);
  const refs = await adminRefs(docs.map((d) => d.createdBy));
  return paged(docs.map((d) => toBlockDTO(d, refs)), q.page, total);
}

export async function createBlock(ctx: AdminActor, raw: unknown): Promise<IpBlockDTO> {
  assertCan(ctx, PERM);
  const input = blockCreateSchema.parse(raw);
  // Same derivation as requestMeta() in src/server/http/handler.ts; the raw IP is not stored or logged.
  const ipHash = input.ip ? anonHash(`ip:${input.ip}`) : (input.ipHash ?? "");
  if (ctx.meta?.ipHash && ctx.meta.ipHash === ipHash) throw new ApiError("validation_failed", "That is your current IP address; blocking it would lock you out.", { ip: "This is your own IP address." });
  const existed = !!(await activeBlock(ipHash));
  const doc = await blockIpHash({ ipHash, minutes: input.minutes, reason: input.reason, source: "manual", by: ctx.user._id });
  await recordSecurityEvent({ type: "ip.blocked", actorId: ctx.user._id, ipHash, meta: { source: "manual", minutes: input.minutes } });
  await auditAdmin(ctx, "security.ip.block", { type: "ip_block", id: doc._id }, { ipHash, minutes: input.minutes, reason: input.reason, extended: existed });
  const refs = await adminRefs([doc.createdBy]);
  return toBlockDTO(doc, refs);
}

export async function deleteBlock(ctx: AdminActor, id: string): Promise<void> {
  assertCan(ctx, PERM);
  const doc = await (await cols.ipBlocks()).findOne({ _id: oid(id) }, { maxTimeMS: queryTimeout() });
  if (!doc) throw new ApiError("not_found", "Block not found.");
  await unblockIpHash(doc.ipHash);
  await auditAdmin(ctx, "security.ip.unblock", { type: "ip_block", id: doc._id }, { ipHash: doc.ipHash, source: doc.source });
}

/* -------------------------------- Lockdown ------------------------------- */

export async function getLockdown(ctx: AdminActor): Promise<LockdownDTO> {
  assertCan(ctx, PERM);
  return (await lockdownDTO()).lockdown;
}

export async function updateLockdown(ctx: AdminActor, raw: unknown): Promise<LockdownDTO> {
  assertCan(ctx, PERM);
  const input = lockdownSchema.parse(raw);
  const before = (await detectionSettings({ fresh: true })).lockdown;
  await setLockdown(input.enabled, input.enabled ? input.reason : null, ctx.user._id, { ipHash: ctx.meta?.ipHash ?? null });
  await auditAdmin(ctx, input.enabled ? "security.lockdown.enable" : "security.lockdown.disable", { type: "settings", id: "security.lockdown" }, { reason: input.reason ?? null, wasEnabled: before.enabled });
  return (await lockdownDTO()).lockdown;
}

/* ------------------------------ Kill switch ------------------------------ */

/** Revoke every admin session except the caller's, and drop all other active elevations. */
export async function killSwitch(ctx: AdminActor, raw: unknown): Promise<{ sessionsRevoked: number; elevationsDropped: number }> {
  assertCan(ctx, PERM);
  const input = killSwitchSchema.parse(raw);
  const sessions = await (await cols.adminSessions()).deleteMany({ _id: { $ne: ctx.session._id } });
  const grants = await (await cols.elevationGrants()).updateMany(
    { status: "active", sessionId: { $ne: ctx.session._id } },
    { $set: { status: "revoked", revokedBy: ctx.user._id, activeUntil: new Date() } },
  );
  await recordSecurityEvent({
    type: "session.revoked",
    severity: "high",
    actorId: ctx.user._id,
    ipHash: ctx.meta?.ipHash ?? null,
    meta: { scope: "all_admins", sessions: sessions.deletedCount, elevations: grants.modifiedCount },
  });
  await auditAdmin(ctx, "security.kill_switch", { type: "admin_sessions", id: null }, { reason: input.reason, sessionsRevoked: sessions.deletedCount, elevationsDropped: grants.modifiedCount });
  return { sessionsRevoked: sessions.deletedCount, elevationsDropped: grants.modifiedCount };
}

