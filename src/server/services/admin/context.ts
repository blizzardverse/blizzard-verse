import "server-only";
import { ObjectId, MongoServerError, type Collection, type Document, type Filter } from "mongodb";
import { queryTimeout } from "@/server/db/client";
import { ApiError } from "@/server/http/errors";
import type { RequestMeta } from "@/server/http/handler";
import type { Permission, SeoFields } from "@/server/models/types";
import { audit } from "@/server/security/audit";
import { assertAnyPermission, assertPermissions, canEditGame } from "@/server/security/jit";
import type { AdminContext } from "@/server/security/session";
import type { PageResult, SeoInputDTO } from "./dto";
import type { PolicyActor } from "./policy";

/** Admin context as seen by services. API routes pass `meta` (ip) for audit entries. */
export type AdminActor = AdminContext & { meta?: RequestMeta };

/**
 * Deny by default: throws 403 unless the actor holds every listed permission.
 * Privileged permissions count only while elevated (JIT); when the role grants
 * one that isn't elevated, the 403 carries fields {elevation:"required", permission}.
 */
export function assertCan(ctx: AdminActor, perm: Permission | Permission[]): void {
  assertPermissions(ctx, perm);
}

/** Throws 403 unless the actor holds at least one of the listed permissions. */
export function assertCanAny(ctx: AdminActor, perms: Permission[]): void {
  assertAnyPermission(ctx, perms);
}

/** Read-only access to an area whose changes need a privileged permission: the role grant suffices (no elevation). */
export function assertHasGrant(ctx: AdminActor, perm: Permission): void {
  if (!ctx.grants.has(perm)) throw new ApiError("forbidden", "You don't have permission to do that.");
}

/** Throws 403 unless the actor may edit this game (games.write, or games.write_own on their own game). */
export function assertCanEditGame(ctx: AdminActor, game: { createdBy?: ObjectId | null }): void {
  if (canEditGame(ctx, game)) return;
  if (ctx.permissions.has("games.write_own")) throw new ApiError("forbidden", "You can only edit games you created.");
  throw new ApiError("forbidden", "You don't have permission to do that.");
}

/** Policy view of the actor: effective permissions only (standing + elevated). */
export function policyActor(ctx: AdminActor): PolicyActor {
  return { userId: ctx.user._id.toHexString(), isOwner: ctx.user.isOwner, permissions: ctx.permissions, grants: ctx.grants };
}

export async function auditAdmin(
  ctx: AdminActor,
  action: string,
  target: { type: string; id: string | ObjectId | null },
  meta: Record<string, string | number | boolean | null> = {},
): Promise<void> {
  await audit({
    actorId: ctx.user._id,
    actorEmail: ctx.user.email,
    action,
    targetType: target.type,
    targetId: target.id,
    meta,
    ip: ctx.meta?.ip ?? null,
  });
}

export function oid(hex: string): ObjectId {
  if (!ObjectId.isValid(hex) || !/^[a-f0-9]{24}$/i.test(hex)) throw new ApiError("bad_request", "Invalid id.");
  return new ObjectId(hex);
}

export function iso(d: Date | null | undefined): string | null {
  return d ? d.toISOString() : null;
}

export function notFound(what = "Item"): ApiError {
  return new ApiError("not_found", `${what} not found.`);
}

export function isDuplicateKey(err: unknown): boolean {
  return err instanceof MongoServerError && err.code === 11000;
}

/** Throws a 409 with a `slug` field error when another document already uses the slug. */
export async function assertUniqueSlug<T extends Document & { _id: ObjectId; slug: string }>(
  col: Collection<T>,
  slug: string,
  excludeId?: ObjectId,
): Promise<void> {
  const filter = (excludeId ? { slug, _id: { $ne: excludeId } } : { slug }) as Filter<T>;
  const found = await col.findOne(filter, { projection: { _id: 1 }, maxTimeMS: queryTimeout() });
  if (found) throw new ApiError("conflict", "That slug is already in use.", { slug: "That slug is already in use." });
}

export function seoToDTO(seo: SeoFields | null | undefined): SeoInputDTO {
  return {
    title: seo?.title ?? null,
    description: seo?.description ?? null,
    canonicalUrl: seo?.canonicalUrl ?? null,
    ogImage: seo?.ogImage ?? null,
    noindex: seo?.noindex ?? false,
  };
}

export function pageResult<T>(items: T[], page: number, pageSize: number, total: number): PageResult<T> {
  return { items, page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

/** Escape user text for use inside a RegExp (search boxes). */
export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function auditChanges(before: Record<string, unknown>, after: Record<string, unknown>, keys: string[]): string {
  const text = (v: unknown) => JSON.stringify(v);
  return keys.filter((k) => text(before[k]) !== text(after[k])).join(",").slice(0, 300);
}
