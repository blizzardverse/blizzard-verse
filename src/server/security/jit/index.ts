import "server-only";
import type { ObjectId } from "mongodb";
import { ApiError } from "@/server/http/errors";
import { isPrivileged, type Permission } from "@/server/models/types";
import { audit } from "@/server/security/audit";
import { recordSecurityEvent } from "@/server/security/detection";
import type { AdminContext } from "@/server/security/session";
import { canEditGame as canEditGamePure, checkAll, checkAny, type OwnableGame, type PermissionCheck } from "./rules";

export * from "./rules";

/**
 * Authorization API for every admin entry point (adminRoute, requireAdminPage,
 * admin services' assertCan). Privileged permissions are only effective while
 * the session holds an active elevation that includes them.
 */

/** Standing (non-privileged) permissions + currently elevated ones. */
export function effectivePermissions(ctx: Pick<AdminContext, "permissions">): ReadonlySet<Permission> {
  return ctx.permissions;
}

export function canEditGame(ctx: Pick<AdminContext, "permissions" | "user">, game: OwnableGame): boolean {
  return canEditGamePure({ userId: ctx.user._id.toHexString(), permissions: ctx.permissions }, game);
}

export const FORBIDDEN_MESSAGE = "You don't have permission to do that.";
export const ELEVATION_MESSAGE = "This action needs temporary elevated access. Request elevation and try again.";

export function elevationRequiredError(permission: Permission): ApiError {
  return new ApiError("forbidden", ELEVATION_MESSAGE, { elevation: "required", permission });
}

export function checkToError(r: PermissionCheck): ApiError | null {
  if (r.ok) return null;
  return r.reason === "elevation_required" ? elevationRequiredError(r.permission) : new ApiError("forbidden", FORBIDDEN_MESSAGE);
}

/** Throws 403 (with {elevation:"required"} when elevation would help) unless every permission is effective. */
export function assertPermissions(ctx: Pick<AdminContext, "permissions" | "grants">, perms: Permission | readonly Permission[]): void {
  const list: readonly Permission[] = Array.isArray(perms) ? perms : [perms as Permission];
  const err = checkToError(checkAll({ grants: ctx.grants, effective: ctx.permissions }, list));
  if (err) throw err;
}

export function assertAnyPermission(ctx: Pick<AdminContext, "permissions" | "grants">, perms: readonly Permission[]): void {
  const err = checkToError(checkAny({ grants: ctx.grants, effective: ctx.permissions }, perms));
  if (err) throw err;
}

/** Audits + reports a privileged action performed under elevation (`jit.used`). Never throws. */
export async function recordJitUse(
  ctx: Pick<AdminContext, "user" | "session">,
  perms: readonly Permission[],
  route: string,
  opts: { method?: string; ip?: string | null; ipHash?: string | null } = {},
): Promise<void> {
  const used = perms.filter(isPrivileged);
  if (!used.length) return;
  const grantId: ObjectId | null = ctx.session.elevation?.grantId ?? null;
  const meta = { permission: used.join(","), route: route.slice(0, 200), method: opts.method ?? null, grantId: grantId?.toHexString() ?? null };
  void recordSecurityEvent({ type: "jit.used", severity: "info", actorId: ctx.user._id, ipHash: opts.ipHash ?? null, meta });
  await audit({ actorId: ctx.user._id, actorEmail: ctx.user.email, action: "jit.used", targetType: "elevation", targetId: grantId, meta, ip: opts.ip ?? null });
}
