import "server-only";
import { randomInt } from "node:crypto";
import { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { ApiError } from "@/server/http/errors";
import type { AdminRoleDoc, AdminUserDoc } from "@/server/models/types";
import { hashPassword } from "@/server/security/password";
import { recordSecurityEvent } from "@/server/security/detection";
import { revokeUserSessions } from "@/server/security/session";
import { getSiteSettings } from "@/server/services/settings";
import type { AdminUserRowDTO } from "./dto";
import { assertCan, auditAdmin, iso, isDuplicateKey, notFound, oid, policyActor, type AdminActor } from "./context";
import { checkUserChange, passwordProblems, type UserChange } from "./policy";
import { userCreateSchema, userUpdateSchema } from "./schemas";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

/** 20 chars from a 57-symbol alphabet (~116 bits), guaranteed to satisfy the policy. */
export function generateOneTimePassword(): string {
  for (;;) {
    let out = "";
    for (let i = 0; i < 20; i++) out += ALPHABET[randomInt(ALPHABET.length)];
    if (passwordProblems(out).length === 0) return out;
  }
}

function toRow(u: AdminUserDoc, roles: Map<string, AdminRoleDoc>, selfId: ObjectId): AdminUserRowDTO {
  const role = roles.get(u.roleId.toHexString());
  return {
    id: u._id.toHexString(),
    name: u.name,
    email: u.email,
    isOwner: u.isOwner,
    status: u.status,
    role: role ? { id: role._id.toHexString(), key: role.key, name: role.name } : null,
    mfaEnabled: Boolean(u.mfa?.enabled),
    lastLoginAt: iso(u.lastLoginAt),
    createdAt: u.createdAt.toISOString(),
    isSelf: u._id.equals(selfId),
  };
}

async function roleMap(): Promise<Map<string, AdminRoleDoc>> {
  const docs = await (await cols.adminRoles()).find({}, { maxTimeMS: queryTimeout() }).limit(100).toArray();
  return new Map(docs.map((r) => [r._id.toHexString(), r]));
}

const USER_PROJECTION = { passwordHash: 0, "mfa.secret": 0 } as const;

export async function listAdminUsers(ctx: AdminActor): Promise<AdminUserRowDTO[]> {
  assertCan(ctx, "users.manage");
  const [docs, roles] = await Promise.all([
    (await cols.adminUsers()).find({}, { projection: USER_PROJECTION, maxTimeMS: queryTimeout() }).sort({ isOwner: -1, name: 1 }).limit(200).toArray(),
    roleMap(),
  ]);
  return docs.map((u) => toRow(u, roles, ctx.user._id));
}

async function activeOwnerCount(): Promise<number> {
  return (await cols.adminUsers()).countDocuments({ isOwner: true, status: "active" }, { maxTimeMS: queryTimeout() });
}

function deny(reason: string | null): void {
  if (reason) throw new ApiError("forbidden", reason);
}

export async function createAdminUser(ctx: AdminActor, raw: unknown): Promise<{ user: AdminUserRowDTO; oneTimePassword: string | null }> {
  assertCan(ctx, "users.manage");
  const input = userCreateSchema.parse(raw);
  const roles = await roleMap();
  const role = roles.get(input.roleId);
  if (!role) throw new ApiError("validation_failed", "Choose a role.", { roleId: "Choose a role." });
  deny(checkUserChange(policyActor(ctx), null, { kind: "create", role, isOwner: input.isOwner }));

  let password: string;
  let oneTimePassword: string | null = null;
  if (input.passwordMode === "set") {
    const problems = passwordProblems(input.password ?? "", { email: input.email, name: input.name, brandName: (await getSiteSettings()).brandName });
    if (problems.length) throw new ApiError("validation_failed", "Password doesn't meet the policy.", { password: problems.join(" ") });
    password = input.password ?? "";
  } else {
    password = generateOneTimePassword();
    oneTimePassword = password;
  }

  const now = new Date();
  const doc: AdminUserDoc = {
    _id: new ObjectId(),
    email: input.email,
    name: input.name,
    passwordHash: await hashPassword(password),
    roleId: role._id,
    isOwner: input.isOwner,
    status: "active",
    mfa: { enabled: false, secret: null, enabledAt: null },
    passwordHistory: [],
    // Treat admin-set passwords as already "changed" now; users are told to change it after first sign-in.
    passwordChangedAt: now,
    lastLoginAt: null,
    failedLogins: 0,
    lockedUntil: null,
    createdAt: now,
    updatedAt: now,
    createdBy: ctx.user._id,
    updatedBy: ctx.user._id,
  };
  try {
    await (await cols.adminUsers()).insertOne(doc);
  } catch (e) {
    if (isDuplicateKey(e)) throw new ApiError("conflict", "An admin with that email already exists.", { email: "An admin with that email already exists." });
    throw e;
  }
  await auditAdmin(ctx, "admin_user.create", { type: "admin_user", id: doc._id }, { email: doc.email, role: role.key, isOwner: doc.isOwner, passwordMode: input.passwordMode });
  void recordSecurityEvent({ type: "admin.user.created", severity: doc.isOwner ? "high" : "medium", actorId: ctx.user._id, ipHash: ctx.meta?.ipHash ?? null, meta: { targetUserId: doc._id.toHexString(), role: role.key, isOwner: doc.isOwner } });
  return { user: toRow(doc, roles, ctx.user._id), oneTimePassword };
}

export async function updateAdminUser(ctx: AdminActor, id: string, raw: unknown): Promise<{ user: AdminUserRowDTO; oneTimePassword: string | null }> {
  assertCan(ctx, "users.manage");
  const _id = oid(id);
  const input = userUpdateSchema.parse(raw);
  const users = await cols.adminUsers();
  const target = await users.findOne({ _id }, { projection: USER_PROJECTION, maxTimeMS: queryTimeout() });
  if (!target) throw notFound("Admin user");
  const roles = await roleMap();
  const actor = policyActor(ctx);
  const targetP = { id: target._id.toHexString(), isOwner: target.isOwner, status: target.status };
  const owners = await activeOwnerCount();

  let change: UserChange;
  let newRole: AdminRoleDoc | undefined;
  if (input.action === "role") {
    newRole = roles.get(input.roleId);
    if (!newRole) throw new ApiError("validation_failed", "Choose a role.", { roleId: "Choose a role." });
    change = { kind: "role", role: newRole };
  } else if (input.action === "owner") change = { kind: "owner", value: input.value };
  else change = { kind: input.action };
  deny(checkUserChange(actor, targetP, change, { activeOwnerCount: owners }));

  const now = new Date();
  let oneTimePassword: string | null = null;
  let revoked = 0;
  const meta: Record<string, string | number | boolean | null> = { email: target.email };
  switch (input.action) {
    case "disable":
      await users.updateOne({ _id }, { $set: { status: "disabled", updatedAt: now, updatedBy: ctx.user._id } });
      revoked = await revokeUserSessions(_id);
      break;
    case "enable":
      await users.updateOne({ _id }, { $set: { status: "active", failedLogins: 0, lockedUntil: null, updatedAt: now, updatedBy: ctx.user._id } });
      break;
    case "role": {
      if (!newRole) throw new ApiError("validation_failed", "Choose a role.");
      meta.fromRole = roles.get(target.roleId.toHexString())?.key ?? null;
      meta.toRole = newRole.key;
      await users.updateOne({ _id }, { $set: { roleId: newRole._id, updatedAt: now, updatedBy: ctx.user._id } });
      revoked = await revokeUserSessions(_id);
      break;
    }
    case "owner":
      meta.isOwner = input.value;
      await users.updateOne({ _id }, { $set: { isOwner: input.value, updatedAt: now, updatedBy: ctx.user._id } });
      revoked = await revokeUserSessions(_id);
      break;
    case "reset_password":
      oneTimePassword = generateOneTimePassword();
      await users.updateOne(
        { _id },
        { $set: { passwordHash: await hashPassword(oneTimePassword), passwordChangedAt: now, failedLogins: 0, lockedUntil: null, updatedAt: now, updatedBy: ctx.user._id } },
      );
      revoked = await revokeUserSessions(_id);
      break;
    case "profile":
      meta.name = input.name;
      await users.updateOne({ _id }, { $set: { name: input.name, updatedAt: now, updatedBy: ctx.user._id } });
      break;
  }
  meta.sessionsRevoked = revoked;
  await auditAdmin(ctx, `admin_user.${input.action}`, { type: "admin_user", id: _id }, meta);
  if (input.action === "role" || input.action === "owner") {
    void recordSecurityEvent({ type: "admin.role.changed", severity: "high", actorId: ctx.user._id, ipHash: ctx.meta?.ipHash ?? null, meta: { targetUserId: id, self: _id.equals(ctx.user._id), action: input.action, toRole: newRole?.key ?? null } });
  } else if (input.action === "disable") {
    void recordSecurityEvent({ type: "admin.user.disabled", severity: "medium", actorId: ctx.user._id, ipHash: ctx.meta?.ipHash ?? null, meta: { targetUserId: id, self: _id.equals(ctx.user._id) } });
  }
  const fresh = await users.findOne({ _id }, { projection: USER_PROJECTION, maxTimeMS: queryTimeout() });
  if (!fresh) throw notFound("Admin user");
  return { user: toRow(fresh, roles, ctx.user._id), oneTimePassword };
}

/** Own account: sign out every other session. */
export async function signOutOtherSessions(ctx: AdminActor): Promise<number> {
  const n = await revokeUserSessions(ctx.user._id, ctx.session._id);
  await auditAdmin(ctx, "auth.sessions.revoke_others", { type: "admin_user", id: ctx.user._id }, { revoked: n });
  return n;
}

export async function ownSessionCount(ctx: AdminActor): Promise<number> {
  return (await cols.adminSessions()).countDocuments({ userId: ctx.user._id, mfaPending: false, expiresAt: { $gt: new Date() } }, { maxTimeMS: queryTimeout() });
}
