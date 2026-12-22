/**
 * Pure Just-In-Time (JIT) access rules. No I/O, so they are unit-tested and
 * shared by the request pipeline (handler.ts, admin-page.ts), admin services
 * and the JIT service.
 *
 * Vocabulary:
 *  - grants:    everything the admin's role (or owner flag) allows, privileged included.
 *  - standing:  grants minus PRIVILEGED_PERMISSIONS — always effective.
 *  - elevated:  privileged permissions of the session's active, unexpired elevation
 *               (intersected with current grants, so a role downgrade takes effect at once).
 *  - effective: standing ∪ elevated. This is what `ctx.permissions` holds.
 */
import { PERMISSIONS, PRIVILEGED_PERMISSIONS, isPrivileged, type Permission, type PrivilegedPermission } from "@/server/models/types";

export const JIT_MIN_MINUTES = 5;
export const JIT_ABSOLUTE_MAX_MINUTES = 240;
export const JIT_DEFAULT_MAX_MINUTES = 30;
export const JIT_REASON_MAX = 300;
/** A pending request not decided within this window expires. */
export const JIT_PENDING_TTL_MS = 15 * 60 * 1000;
/** Grant documents are kept (TTL) this long as an audit trail. */
export const JIT_GRANT_RETENTION_MS = 180 * 24 * 60 * 60 * 1000;

export interface ElevationState {
  permissions: readonly PrivilegedPermission[];
  until: Date;
}

export interface PermissionSets {
  grants: ReadonlySet<Permission>;
  standing: ReadonlySet<Permission>;
  elevated: ReadonlySet<PrivilegedPermission>;
  effective: ReadonlySet<Permission>;
}

export function elevationActive(e: ElevationState | null | undefined, now: number): e is ElevationState {
  return !!e && e.until.getTime() > now && e.permissions.length > 0;
}

export function computePermissions(input: { isOwner: boolean; rolePermissions: readonly Permission[] | null | undefined; elevation: ElevationState | null | undefined; now: number }): PermissionSets {
  const grants = new Set<Permission>(input.isOwner ? PERMISSIONS : (input.rolePermissions ?? []).filter((p): p is Permission => (PERMISSIONS as readonly string[]).includes(p)));
  const standing = new Set<Permission>([...grants].filter((p) => !isPrivileged(p)));
  const elevated = new Set<PrivilegedPermission>();
  if (elevationActive(input.elevation, input.now)) {
    for (const p of input.elevation.permissions) if (grants.has(p) && isPrivileged(p)) elevated.add(p);
  }
  const effective = new Set<Permission>([...standing, ...elevated]);
  return { grants, standing, elevated, effective };
}

export type PermissionCheck = { ok: true } | { ok: false; reason: "elevation_required"; permission: PrivilegedPermission } | { ok: false; reason: "forbidden"; permission: Permission };

/** Evaluate one permission: standing → ok; privileged and grantable but not elevated → elevation required. */
export function checkPermission(sets: Pick<PermissionSets, "grants" | "effective">, perm: Permission): PermissionCheck {
  if (sets.effective.has(perm)) return { ok: true };
  if (isPrivileged(perm) && sets.grants.has(perm)) return { ok: false, reason: "elevation_required", permission: perm };
  return { ok: false, reason: "forbidden", permission: perm };
}

/** All listed permissions must pass; the first failure is reported (forbidden wins over elevation). */
export function checkAll(sets: Pick<PermissionSets, "grants" | "effective">, perms: readonly Permission[]): PermissionCheck {
  let elevation: PermissionCheck | null = null;
  for (const p of perms) {
    const r = checkPermission(sets, p);
    if (r.ok) continue;
    if (r.reason === "forbidden") return r;
    elevation ??= r;
  }
  return elevation ?? { ok: true };
}

/** At least one listed permission must pass. */
export function checkAny(sets: Pick<PermissionSets, "grants" | "effective">, perms: readonly Permission[]): PermissionCheck {
  let first: PermissionCheck | null = null;
  for (const p of perms) {
    const r = checkPermission(sets, p);
    if (r.ok) return r;
    if (!first || (first.ok === false && first.reason === "forbidden" && r.reason === "elevation_required")) first = r;
  }
  return first ?? { ok: true };
}

export interface ElevationRequestInput {
  permissions: readonly Permission[];
  minutes: number;
  reason: string;
}

/** Validates an elevation request against the requester's grants and settings. Returns field errors (empty = ok). */
export function validateElevationRequest(input: ElevationRequestInput, grants: ReadonlySet<Permission>, maxMinutes: number): Record<string, string> {
  const errors: Record<string, string> = {};
  const max = clampMaxMinutes(maxMinutes);
  if (input.permissions.length === 0) errors.permissions = "Choose at least one permission.";
  const notPrivileged = input.permissions.filter((p) => !isPrivileged(p));
  if (notPrivileged.length) errors.permissions = `These permissions don't need elevation: ${notPrivileged.join(", ")}.`;
  const notGranted = input.permissions.filter((p) => !grants.has(p));
  if (notGranted.length) errors.permissions = `Your role doesn't include: ${notGranted.join(", ")}.`;
  if (!Number.isInteger(input.minutes) || input.minutes < JIT_MIN_MINUTES || input.minutes > max) errors.minutes = `Choose between ${JIT_MIN_MINUTES} and ${max} minutes.`;
  const reason = input.reason.trim();
  if (reason.length < 5) errors.reason = "Explain briefly why you need access.";
  else if (reason.length > JIT_REASON_MAX) errors.reason = `Use at most ${JIT_REASON_MAX} characters.`;
  return errors;
}

export function clampMaxMinutes(v: number): number {
  if (!Number.isFinite(v)) return JIT_DEFAULT_MAX_MINUTES;
  return Math.min(JIT_ABSOLUTE_MAX_MINUTES, Math.max(JIT_MIN_MINUTES, Math.trunc(v)));
}

export interface ApproverInfo {
  userId: string;
  sets: Pick<PermissionSets, "grants" | "effective">;
}

/**
 * Who may approve/deny a pending elevation: a DIFFERENT admin who holds
 * users.manage both as a role grant and in an active elevation of their own.
 */
export function canDecideGrant(approver: ApproverInfo, grant: { userId: string; status: string }): string | null {
  if (grant.status !== "pending") return "This request is no longer pending.";
  if (approver.userId === grant.userId) return "You can't approve your own request.";
  const r = checkPermission(approver.sets, "users.manage");
  if (!r.ok) return r.reason === "elevation_required" ? "elevation_required" : "You don't have permission to approve requests.";
  return null;
}

/** Who may revoke an elevation early: the owner of the grant, or anyone elevated with security.manage. */
export function canRevokeGrant(actor: ApproverInfo, grant: { userId: string; status: string }): string | null {
  if (grant.status !== "active" && grant.status !== "pending") return "This elevation has already ended.";
  if (actor.userId === grant.userId) return null;
  const r = checkPermission(actor.sets, "security.manage");
  if (!r.ok) return r.reason === "elevation_required" ? "elevation_required" : "You don't have permission to revoke other admins' access.";
  return null;
}

/** Privileged permissions a set of grants could be elevated to (for the UI). */
export function elevatablePermissions(grants: ReadonlySet<Permission>): PrivilegedPermission[] {
  return PRIVILEGED_PERMISSIONS.filter((p) => grants.has(p));
}

export interface OwnableGame {
  createdBy?: { toString(): string } | string | null;
}

/** Ownership-aware edit right: games.write, or games.write_own on a game the admin created. */
export function canEditGame(actor: { userId: string; permissions: ReadonlySet<Permission> }, game: OwnableGame): boolean {
  if (actor.permissions.has("games.write")) return true;
  if (!actor.permissions.has("games.write_own")) return false;
  const owner = game.createdBy ? game.createdBy.toString() : null;
  return owner !== null && owner === actor.userId;
}
