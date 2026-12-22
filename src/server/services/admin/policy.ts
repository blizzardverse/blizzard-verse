/**
 * Pure admin authorization rules (no I/O) so they can be unit-tested and
 * reused by services. Deny by default: every function returns either `null`
 * (allowed) or a human-readable reason (denied).
 */
import { PERMISSIONS, isPrivileged, type Permission } from "@/server/models/types";
import { passwordPolicyProblems } from "@/server/services/auth/password-policy";

/**
 * `permissions` are the actor's EFFECTIVE permissions: standing ones plus
 * privileged ones only while elevated (JIT). Owners are not exempt: an owner
 * holds every standing permission and may elevate to any privileged one.
 */
export interface PolicyActor {
  userId: string;
  isOwner: boolean;
  permissions: ReadonlySet<Permission>;
  /** Role grants incl. privileged (used only to phrase "elevate first" messages). */
  grants?: ReadonlySet<Permission>;
}

export interface PolicyTargetUser {
  id: string;
  isOwner: boolean;
  status: "active" | "disabled";
}

export interface PolicyRole {
  key: string;
  system: boolean;
  permissions: readonly Permission[];
}

export function isPermission(v: string): v is Permission {
  return (PERMISSIONS as readonly string[]).includes(v);
}

/**
 * Permissions in `wanted` the actor does not currently hold. Privileged ones
 * count only while elevated — owners included (no standing privileged access).
 */
export function missingPermissions(actor: PolicyActor, wanted: readonly Permission[]): Permission[] {
  return [...new Set(wanted)].filter((p) => !actor.permissions.has(p));
}

function missingMessage(actor: PolicyActor, missing: Permission[], prefix: string): string {
  const elevatable = missing.filter((p) => isPrivileged(p) && actor.grants?.has(p));
  const hint = elevatable.length === missing.length && elevatable.length > 0 ? " Elevate to them first." : "";
  return `${prefix} (${missing.join(", ")}).${hint}`;
}

function managesUsers(actor: PolicyActor): boolean {
  return actor.permissions.has("users.manage");
}

/** An actor may only grant (via a role) permissions they hold themselves (standing or elevated). */
export function canGrantRole(actor: PolicyActor, role: PolicyRole): string | null {
  if (!managesUsers(actor)) return "You don't have permission to manage admin users.";
  const missing = missingPermissions(actor, role.permissions);
  if (missing.length) return missingMessage(actor, missing, "You can't assign a role with permissions you don't have");
  return null;
}

export type UserChange =
  | { kind: "create"; role: PolicyRole; isOwner: boolean }
  | { kind: "role"; role: PolicyRole }
  | { kind: "owner"; value: boolean }
  | { kind: "disable" }
  | { kind: "enable" }
  | { kind: "reset_password" }
  | { kind: "profile" };

/**
 * Rules for changing admin users:
 *  - requires users.manage
 *  - nobody changes their own role/owner flag/status/password here (use account settings)
 *  - only owners may create, modify or disable owners, or make someone an owner
 *  - assigned roles may not carry permissions the actor lacks
 *  - the last active owner can't be demoted or disabled
 */
export function checkUserChange(
  actor: PolicyActor,
  target: PolicyTargetUser | null,
  change: UserChange,
  opts: { activeOwnerCount?: number } = {},
): string | null {
  if (!managesUsers(actor)) return "You don't have permission to manage admin users.";

  if (change.kind === "create") {
    if (change.isOwner && !actor.isOwner) return "Only owners can create owner accounts.";
    return canGrantRole(actor, change.role);
  }

  if (!target) return "User not found.";
  const self = target.id === actor.userId;
  if (self && change.kind !== "profile") {
    if (change.kind === "role" || change.kind === "owner") return "You can't change your own role.";
    if (change.kind === "disable") return "You can't disable your own account.";
    if (change.kind === "reset_password") return "Change your own password from Settings → Account security.";
    if (change.kind === "enable") return "Your account is already active.";
  }
  if (target.isOwner && !actor.isOwner) return "Only owners can modify owner accounts.";

  switch (change.kind) {
    case "owner":
      if (!actor.isOwner) return "Only owners can grant or remove owner access.";
      if (!change.value && target.isOwner && (opts.activeOwnerCount ?? 0) <= 1) return "There must always be at least one active owner.";
      return null;
    case "role":
      return canGrantRole(actor, change.role);
    case "disable":
      if (target.status === "disabled") return "This account is already disabled.";
      if (target.isOwner && (opts.activeOwnerCount ?? 0) <= 1) return "There must always be at least one active owner.";
      return null;
    case "enable":
      if (target.status === "active") return "This account is already active.";
      return null;
    case "reset_password":
    case "profile":
      return null;
  }
}

export type RoleChange =
  | { kind: "create"; permissions: readonly Permission[] }
  | { kind: "update"; role: PolicyRole; permissions: readonly Permission[]; actorRoleKey: string | null }
  | { kind: "delete"; role: PolicyRole; usersAssigned: number };

/**
 * Rules for custom roles: system roles are read-only and undeletable; an actor
 * can't create or edit a role to include permissions they don't hold; a role
 * still assigned to users can't be deleted; non-owners can't edit their own role
 * (prevents removing users.manage from oneself by accident and self-escalation).
 */
export function checkRoleChange(actor: PolicyActor, change: RoleChange): string | null {
  if (!managesUsers(actor)) return "You don't have permission to manage roles.";
  if (change.kind === "create") {
    const missing = missingPermissions(actor, change.permissions);
    return missing.length ? missingMessage(actor, missing, "You can't grant permissions you don't have") : null;
  }
  if (change.role.system) return "System roles are read-only.";
  if (change.kind === "delete") {
    if (change.usersAssigned > 0) return `This role is assigned to ${change.usersAssigned} user(s). Reassign them first.`;
    return null;
  }
  if (!actor.isOwner && change.actorRoleKey === change.role.key) return "You can't edit the role you are assigned to.";
  // Must hold every permission the role currently has and every one it will have:
  // otherwise a user could strip or add permissions beyond their own reach.
  const missing = missingPermissions(actor, [...change.role.permissions, ...change.permissions]);
  if (missing.length) return missingMessage(actor, missing, "You can't change a role that includes permissions you don't have");
  return null;
}

/** Strict password policy for admin-set passwords (length, classes, common/breached list, email/name/brand). */
export function passwordProblems(password: string, context: { email?: string; name?: string; brandName?: string } = {}): string[] {
  return passwordPolicyProblems(password, context);
}

/** Permissions in a role that are only usable through JIT elevation. */
export function privilegedIn(perms: readonly Permission[]): Permission[] {
  return perms.filter(isPrivileged);
}

/** Navigation visibility (UI only; services re-check). */
export function canSee(permissions: ReadonlySet<Permission>, required: Permission | Permission[] | null, mode: "all" | "any" = "all"): boolean {
  if (!required) return true;
  const list = Array.isArray(required) ? required : [required];
  return mode === "all" ? list.every((p) => permissions.has(p)) : list.some((p) => permissions.has(p));
}
