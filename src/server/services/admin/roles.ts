import "server-only";
import { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { ApiError } from "@/server/http/errors";
import type { AdminRoleDoc } from "@/server/models/types";
import type { OptionDTO, RoleDTO } from "./dto";
import { assertCan, auditAdmin, isDuplicateKey, notFound, oid, policyActor, type AdminActor } from "./context";
import { checkRoleChange } from "./policy";
import { roleInputSchema } from "./schemas";

function toDTO(r: AdminRoleDoc, userCount: number): RoleDTO {
  return { id: r._id.toHexString(), key: r.key, name: r.name, description: r.description ?? "", permissions: r.permissions, system: r.system, userCount };
}

async function userCounts(): Promise<Map<string, number>> {
  const rows = await (await cols.adminUsers())
    .aggregate<{ _id: ObjectId; n: number }>([{ $group: { _id: "$roleId", n: { $sum: 1 } } }, { $limit: 200 }], { maxTimeMS: queryTimeout() })
    .toArray();
  return new Map(rows.map((r) => [r._id.toHexString(), r.n]));
}

export async function listRoles(ctx: AdminActor): Promise<RoleDTO[]> {
  assertCan(ctx, "users.manage");
  const [docs, counts] = await Promise.all([(await cols.adminRoles()).find({}, { maxTimeMS: queryTimeout() }).sort({ system: -1, name: 1 }).limit(100).toArray(), userCounts()]);
  return docs.map((r) => toDTO(r, counts.get(r._id.toHexString()) ?? 0));
}

export async function roleOptions(ctx: AdminActor): Promise<OptionDTO[]> {
  assertCan(ctx, "users.manage");
  const docs = await (await cols.adminRoles()).find({}, { projection: { name: 1 }, maxTimeMS: queryTimeout() }).sort({ name: 1 }).limit(100).toArray();
  return docs.map((r) => ({ id: r._id.toHexString(), label: r.name }));
}

function deny(reason: string | null): void {
  if (reason) throw new ApiError("forbidden", reason);
}

export async function createRole(ctx: AdminActor, raw: unknown): Promise<RoleDTO> {
  assertCan(ctx, "users.manage");
  const i = roleInputSchema.parse(raw);
  deny(checkRoleChange(policyActor(ctx), { kind: "create", permissions: i.permissions }));
  const now = new Date();
  const doc: AdminRoleDoc = {
    _id: new ObjectId(),
    key: i.key,
    name: i.name,
    description: i.description,
    permissions: i.permissions,
    system: false,
    createdAt: now,
    updatedAt: now,
    createdBy: ctx.user._id,
    updatedBy: ctx.user._id,
  };
  try {
    await (await cols.adminRoles()).insertOne(doc);
  } catch (e) {
    if (isDuplicateKey(e)) throw new ApiError("conflict", "A role with that key already exists.", { key: "A role with that key already exists." });
    throw e;
  }
  await auditAdmin(ctx, "role.create", { type: "role", id: doc._id }, { key: doc.key, permissions: doc.permissions.join(",") });
  return toDTO(doc, 0);
}

export async function updateRole(ctx: AdminActor, id: string, raw: unknown): Promise<RoleDTO> {
  assertCan(ctx, "users.manage");
  const _id = oid(id);
  const i = roleInputSchema.parse(raw);
  const c = await cols.adminRoles();
  const role = await c.findOne({ _id }, { maxTimeMS: queryTimeout() });
  if (!role) throw notFound("Role");
  if (i.key !== role.key) throw new ApiError("validation_failed", "A role's key can't change.", { key: "A role's key can't change." });
  deny(checkRoleChange(policyActor(ctx), { kind: "update", role, permissions: i.permissions, actorRoleKey: ctx.role?.key ?? null }));
  const after = await c.findOneAndUpdate(
    { _id, system: false },
    { $set: { name: i.name, description: i.description, permissions: i.permissions, updatedAt: new Date(), updatedBy: ctx.user._id } },
    { returnDocument: "after", maxTimeMS: queryTimeout() },
  );
  if (!after) throw notFound("Role");
  const added = i.permissions.filter((p) => !role.permissions.includes(p));
  const removed = role.permissions.filter((p) => !i.permissions.includes(p));
  await auditAdmin(ctx, "role.update", { type: "role", id: _id }, { key: role.key, added: added.join(","), removed: removed.join(",") });
  const n = await (await cols.adminUsers()).countDocuments({ roleId: _id }, { maxTimeMS: queryTimeout() });
  return toDTO(after, n);
}

export async function deleteRole(ctx: AdminActor, id: string): Promise<void> {
  assertCan(ctx, "users.manage");
  const _id = oid(id);
  const c = await cols.adminRoles();
  const role = await c.findOne({ _id }, { maxTimeMS: queryTimeout() });
  if (!role) throw notFound("Role");
  const n = await (await cols.adminUsers()).countDocuments({ roleId: _id }, { maxTimeMS: queryTimeout() });
  deny(checkRoleChange(policyActor(ctx), { kind: "delete", role, usersAssigned: n }));
  await c.deleteOne({ _id, system: false });
  await auditAdmin(ctx, "role.delete", { type: "role", id: _id }, { key: role.key });
}
