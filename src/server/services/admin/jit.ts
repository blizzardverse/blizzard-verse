import "server-only";
import { ObjectId, type Filter } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { ApiError } from "@/server/http/errors";
import type { AdminUserDoc, ElevationGrantDoc, PrivilegedPermission } from "@/server/models/types";
import { recordSecurityEvent } from "@/server/security/detection";
import {
  JIT_GRANT_RETENTION_MS,
  JIT_PENDING_TTL_MS,
  canDecideGrant,
  canRevokeGrant,
  clampMaxMinutes,
  computePermissions,
  elevationRequiredError,
  validateElevationRequest,
} from "@/server/security/jit";
import { verifyStepUp } from "@/server/services/auth/mfa";
import { getSiteSettings } from "@/server/services/settings";
import type { ElevationGrantDTO } from "./dto";
import { auditAdmin, iso, notFound, oid, type AdminActor } from "./context";
import { elevationRequestSchema, grantDecisionSchema, grantListQuerySchema } from "./schemas";

/**
 * Just-In-Time privileged access.
 *  request  → step-up (password + TOTP) → `active` (self) or `pending` (approval required)
 *  approve  → a DIFFERENT admin elevated with users.manage; the elevation starts then
 *  deny     → same approver rule
 *  revoke   → the grant's owner (drop privileges) or anyone elevated with security.manage
 *  expiry   → at `until` (session.ts clears it on the next request; listings sweep stale grants)
 * The active elevation lives on the session (one per session) and on the grant doc.
 */

function actorInfo(ctx: AdminActor) {
  return { userId: ctx.user._id.toHexString(), sets: { grants: ctx.grants, effective: ctx.permissions } };
}

function event(ctx: AdminActor, type: "jit.requested" | "jit.granted" | "jit.denied" | "jit.revoked" | "jit.expired", meta: Record<string, string | number | boolean | null>, actorId?: ObjectId) {
  void recordSecurityEvent({ type, actorId: actorId ?? ctx.user._id, ipHash: ctx.meta?.ipHash ?? null, meta });
}

async function users(ids: ObjectId[]): Promise<Map<string, Pick<AdminUserDoc, "_id" | "name" | "email">>> {
  if (!ids.length) return new Map();
  const docs = await (await cols.adminUsers()).find({ _id: { $in: ids } }, { projection: { name: 1, email: 1 }, maxTimeMS: queryTimeout() }).limit(200).toArray();
  return new Map(docs.map((u) => [u._id.toHexString(), u]));
}

async function toDTOs(ctx: AdminActor, docs: ElevationGrantDoc[]): Promise<ElevationGrantDTO[]> {
  const ids = [...new Map(docs.flatMap((d) => [d.userId, d.approvedBy, d.revokedBy]).filter((x): x is ObjectId => x instanceof ObjectId).map((x) => [x.toHexString(), x])).values()];
  const map = await users(ids);
  const name = (id: ObjectId | null | undefined) => (id ? (map.get(id.toHexString())?.name ?? "(deleted)") : null);
  return docs.map((d) => {
    const u = map.get(d.userId.toHexString());
    return {
      id: d._id.toHexString(),
      user: { id: d.userId.toHexString(), name: u?.name ?? "(deleted)", email: u?.email ?? "" },
      permissions: d.permissions,
      reason: d.reason,
      durationMinutes: d.durationMinutes,
      status: d.status,
      requestedAt: d.requestedAt.toISOString(),
      decidedAt: iso(d.decidedAt),
      activeUntil: iso(d.activeUntil),
      approvedBy: name(d.approvedBy),
      revokedBy: name(d.revokedBy),
      isMine: d.userId.equals(ctx.user._id),
      isCurrentSession: d.sessionId.equals(ctx.session._id),
    };
  });
}

/** Marks pending requests past their decision window and active grants past `activeUntil` as expired (audited). */
async function sweepStale(ctx: AdminActor): Promise<void> {
  const grants = await cols.elevationGrants();
  const now = new Date();
  const stale = await grants
    .find({ $or: [{ status: "pending", requestedAt: { $lte: new Date(now.getTime() - JIT_PENDING_TTL_MS) } }, { status: "active", activeUntil: { $lte: now } }] }, { maxTimeMS: queryTimeout() })
    .limit(100)
    .toArray();
  for (const g of stale) {
    const res = await grants.updateOne({ _id: g._id, status: g.status }, { $set: { status: "expired", decidedAt: g.decidedAt ?? now } });
    if (res.modifiedCount !== 1) continue;
    await (await cols.adminSessions()).updateOne({ _id: g.sessionId, "elevation.grantId": g._id }, { $set: { elevation: null } });
    await auditAdmin(ctx, "jit.expired", { type: "elevation", id: g._id }, { userId: g.userId.toHexString(), was: g.status, permissions: g.permissions.join(",") });
    event(ctx, "jit.expired", { grantId: g._id.toHexString(), was: g.status }, g.userId);
  }
}

export async function listGrants(ctx: AdminActor, rawQuery: unknown): Promise<ElevationGrantDTO[]> {
  const { scope } = grantListQuerySchema.parse(rawQuery);
  await sweepStale(ctx);
  let filter: Filter<ElevationGrantDoc>;
  if (scope === "mine") filter = { userId: ctx.user._id };
  else if (scope === "pending") {
    // Approvers (role grants users.manage) see others' pending requests; deciding still needs elevation.
    if (!ctx.grants.has("users.manage")) throw new ApiError("forbidden", "You don't have permission to do that.");
    filter = { status: "pending", userId: { $ne: ctx.user._id } };
  } else {
    if (!ctx.permissions.has("security.manage")) {
      if (ctx.grants.has("security.manage")) throw elevationRequiredError("security.manage");
      throw new ApiError("forbidden", "You don't have permission to do that.");
    }
    filter = { status: "active" };
  }
  const docs = await (await cols.elevationGrants()).find(filter, { maxTimeMS: queryTimeout() }).sort({ requestedAt: -1 }).limit(50).toArray();
  return toDTOs(ctx, docs);
}

async function activate(ctx: AdminActor, grant: ElevationGrantDoc, approvedBy: ObjectId | null): Promise<ElevationGrantDoc | null> {
  const now = new Date();
  const until = new Date(now.getTime() + grant.durationMinutes * 60_000);
  const sessions = await cols.adminSessions();
  const session = await sessions.findOne({ _id: grant.sessionId }, { projection: { elevation: 1, userId: 1 } });
  if (!session) return null;
  const grants = await cols.elevationGrants();
  const updated = await grants.findOneAndUpdate(
    { _id: grant._id, status: grant.status },
    { $set: { status: "active", approvedBy, decidedAt: now, activeUntil: until } },
    { returnDocument: "after" },
  );
  if (!updated) return null;
  // One elevation per session: a previous active grant is superseded.
  const prev = session.elevation?.grantId;
  if (prev && !prev.equals(grant._id)) {
    await grants.updateOne({ _id: prev, status: "active" }, { $set: { status: "revoked", revokedBy: grant.userId, decidedAt: now } });
    await auditAdmin(ctx, "jit.revoked", { type: "elevation", id: prev }, { reason: "superseded", userId: grant.userId.toHexString() });
  }
  await sessions.updateOne({ _id: grant.sessionId }, { $set: { elevation: { grantId: grant._id, permissions: grant.permissions, until } } });
  return updated;
}

export async function requestElevation(ctx: AdminActor, raw: unknown): Promise<{ grant: ElevationGrantDTO }> {
  const input = elevationRequestSchema.parse(raw);
  const settings = await getSiteSettings();
  const maxMinutes = clampMaxMinutes(settings.security.jit.maxMinutes);
  const errors = validateElevationRequest(input, ctx.grants, maxMinutes);
  if (Object.keys(errors).length) throw new ApiError("validation_failed", "Some fields are invalid.", errors);
  const grants = await cols.elevationGrants();
  const pending = await grants.findOne({ sessionId: ctx.session._id, status: "pending", requestedAt: { $gt: new Date(Date.now() - JIT_PENDING_TTL_MS) } }, { projection: { _id: 1 } });
  if (pending) throw new ApiError("conflict", "You already have a pending request. Wait for a decision or cancel it.");

  if (!ctx.meta) throw new ApiError("bad_request", "Missing request context.");
  // Step-up: current password AND TOTP (when enabled); refreshes reauthAt.
  await verifyStepUp(ctx, { password: input.password, code: input.code }, ctx.meta);

  const now = new Date();
  const doc: ElevationGrantDoc = {
    _id: new ObjectId(),
    userId: ctx.user._id,
    sessionId: ctx.session._id,
    permissions: input.permissions as PrivilegedPermission[],
    reason: input.reason,
    durationMinutes: input.minutes,
    status: "pending",
    requestedAt: now,
    approvedBy: null,
    decidedAt: null,
    activeUntil: null,
    revokedBy: null,
    expiresAt: new Date(now.getTime() + JIT_GRANT_RETENTION_MS),
  };
  await grants.insertOne(doc);
  const meta = { permissions: doc.permissions.join(","), minutes: doc.durationMinutes, approval: settings.security.jit.requireApproval };
  await auditAdmin(ctx, "jit.requested", { type: "elevation", id: doc._id }, { ...meta, reason: doc.reason.slice(0, 300) });
  event(ctx, "jit.requested", { grantId: doc._id.toHexString(), ...meta });

  if (settings.security.jit.requireApproval) {
    const [dto] = await toDTOs(ctx, [doc]);
    if (!dto) throw notFound("Request");
    return { grant: dto };
  }
  const active = await activate(ctx, doc, null);
  if (!active) throw new ApiError("conflict", "Your session changed. Sign in again and retry.");
  await auditAdmin(ctx, "jit.granted", { type: "elevation", id: doc._id }, { ...meta, selfApproved: true, until: iso(active.activeUntil) });
  event(ctx, "jit.granted", { grantId: doc._id.toHexString(), selfApproved: true, ...meta });
  const [dto] = await toDTOs(ctx, [active]);
  if (!dto) throw notFound("Request");
  return { grant: dto };
}

function deny(reason: string | null, perm: "users.manage" | "security.manage"): void {
  if (!reason) return;
  if (reason === "elevation_required") throw elevationRequiredError(perm);
  throw new ApiError("forbidden", reason);
}

export async function decideGrant(ctx: AdminActor, id: string, raw: unknown): Promise<{ grant: ElevationGrantDTO }> {
  const input = grantDecisionSchema.parse(raw);
  const _id = oid(id);
  await sweepStale(ctx);
  const grants = await cols.elevationGrants();
  const grant = await grants.findOne({ _id }, { maxTimeMS: queryTimeout() });
  if (!grant) throw notFound("Request");
  const target = { userId: grant.userId.toHexString(), status: grant.status };
  const now = new Date();
  let result: ElevationGrantDoc | null = null;

  if (input.action === "approve" || input.action === "deny") {
    deny(canDecideGrant(actorInfo(ctx), target), "users.manage");
    if (input.action === "approve") {
      // Re-check eligibility at approval time (the requester's role may have changed).
      const requester = await (await cols.adminUsers()).findOne({ _id: grant.userId, status: "active" });
      const role = requester ? await (await cols.adminRoles()).findOne({ _id: requester.roleId }) : null;
      const sets = requester ? computePermissions({ isOwner: requester.isOwner, rolePermissions: role?.permissions, elevation: null, now: now.getTime() }) : null;
      if (!sets || grant.permissions.some((p) => !sets.grants.has(p))) throw new ApiError("conflict", "The requester's role no longer includes these permissions.");
      result = await activate(ctx, grant, ctx.user._id);
      if (!result) {
        await grants.updateOne({ _id, status: "pending" }, { $set: { status: "expired", decidedAt: now } });
        throw new ApiError("conflict", "The requester's session has ended; the request expired.");
      }
      await auditAdmin(ctx, "jit.granted", { type: "elevation", id: _id }, { userId: grant.userId.toHexString(), permissions: grant.permissions.join(","), until: iso(result.activeUntil) });
      event(ctx, "jit.granted", { grantId: id, approvedFor: grant.userId.toHexString(), permissions: grant.permissions.join(",") });
    } else {
      result = await grants.findOneAndUpdate({ _id, status: "pending" }, { $set: { status: "denied", approvedBy: ctx.user._id, decidedAt: now } }, { returnDocument: "after" });
      if (!result) throw new ApiError("conflict", "This request is no longer pending.");
      await auditAdmin(ctx, "jit.denied", { type: "elevation", id: _id }, { userId: grant.userId.toHexString(), permissions: grant.permissions.join(","), note: input.note ?? null });
      event(ctx, "jit.denied", { grantId: id, userId: grant.userId.toHexString() });
    }
  } else {
    deny(canRevokeGrant(actorInfo(ctx), target), "security.manage");
    result = await revokeGrantDoc(ctx, grant, input.note ?? null);
  }
  const [dto] = await toDTOs(ctx, [result]);
  if (!dto) throw notFound("Request");
  return { grant: dto };
}

async function revokeGrantDoc(ctx: AdminActor, grant: ElevationGrantDoc, note: string | null): Promise<ElevationGrantDoc> {
  const now = new Date();
  const result = await (await cols.elevationGrants()).findOneAndUpdate(
    { _id: grant._id, status: { $in: ["pending", "active"] } },
    { $set: { status: "revoked", revokedBy: ctx.user._id, decidedAt: now } },
    { returnDocument: "after" },
  );
  if (!result) throw new ApiError("conflict", "This elevation has already ended.");
  await (await cols.adminSessions()).updateOne({ _id: grant.sessionId, "elevation.grantId": grant._id }, { $set: { elevation: null } });
  const self = grant.userId.equals(ctx.user._id);
  await auditAdmin(ctx, "jit.revoked", { type: "elevation", id: grant._id }, { userId: grant.userId.toHexString(), self, was: grant.status, note });
  event(ctx, "jit.revoked", { grantId: grant._id.toHexString(), self, was: grant.status });
  return result;
}

/** "Drop privileges": ends the current session's elevation (and cancels its pending request). */
export async function dropElevation(ctx: AdminActor): Promise<{ dropped: number }> {
  const grants = await cols.elevationGrants();
  const docs = await grants.find({ sessionId: ctx.session._id, status: { $in: ["pending", "active"] } }, { maxTimeMS: queryTimeout() }).limit(10).toArray();
  let dropped = 0;
  for (const g of docs) {
    try {
      await revokeGrantDoc(ctx, g, "dropped");
      dropped++;
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
    }
  }
  await (await cols.adminSessions()).updateOne({ _id: ctx.session._id }, { $set: { elevation: null } });
  return { dropped };
}
