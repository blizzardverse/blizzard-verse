import { describe, expect, it } from "vitest";
import { PERMISSIONS, PRIVILEGED_PERMISSIONS, isPrivileged, type Permission } from "@/server/models/types";
import { canGrantRole, checkRoleChange, checkUserChange, missingPermissions, passwordProblems, type PolicyActor } from "./policy";

const actor = (perms: Permission[], opts: { isOwner?: boolean; userId?: string } = {}): PolicyActor => ({
  userId: opts.userId ?? "a".repeat(24),
  isOwner: opts.isOwner ?? false,
  permissions: new Set(opts.isOwner ? PERMISSIONS : perms),
});
/** Owner with every privileged permission elevated (privileged access is never standing). */
const owner = actor([], { isOwner: true });
/** Owner without an elevation: standing permissions only. */
const ownerNotElevated: PolicyActor = { userId: "c".repeat(24), isOwner: true, permissions: new Set(PERMISSIONS.filter((p) => !isPrivileged(p))), grants: new Set(PERMISSIONS) };
const manager = actor(["users.manage", "games.read", "games.write"]);
const editorRole = { key: "editor", system: false, permissions: ["games.read", "games.write"] as Permission[] };
const adminRole = { key: "admin", system: true, permissions: [...PERMISSIONS] };
const target = (o: Partial<{ id: string; isOwner: boolean; status: "active" | "disabled" }> = {}) => ({ id: "b".repeat(24), isOwner: false, status: "active" as const, ...o });

describe("missingPermissions / canGrantRole", () => {
  it("owners hold everything", () => {
    expect(missingPermissions(owner, [...PERMISSIONS])).toEqual([]);
  });
  it("lists permissions the actor lacks", () => {
    expect(missingPermissions(manager, ["games.read", "settings.write"])).toEqual(["settings.write"]);
  });
  it("prevents granting a role with permissions the actor lacks", () => {
    expect(canGrantRole(manager, editorRole)).toBeNull();
    expect(canGrantRole(manager, adminRole)).toMatch(/don't have/);
  });
  it("requires users.manage", () => {
    expect(canGrantRole(actor(["games.read", "games.write"]), editorRole)).toMatch(/permission/);
  });
});

describe("JIT: privileged permissions only while elevated", () => {
  it("an owner without elevation can't manage users or grant privileged permissions", () => {
    expect(canGrantRole(ownerNotElevated, editorRole)).toMatch(/permission to manage/);
    expect(checkRoleChange(ownerNotElevated, { kind: "create", permissions: ["games.read"] })).toMatch(/permission/);
    expect(checkUserChange(ownerNotElevated, target(), { kind: "disable" })).toMatch(/permission/);
  });
  it("an elevated users.manage holder can't grant privileged permissions they haven't elevated", () => {
    const elevatedManager: PolicyActor = { ...manager, grants: new Set<Permission>(["users.manage", "games.read", "games.write", "settings.write"]) };
    const r = checkRoleChange(elevatedManager, { kind: "create", permissions: ["settings.write"] });
    expect(r).toMatch(/settings.write/);
    expect(r).toMatch(/Elevate/);
  });
  it("privileged permissions in roles are allowed (usable only via JIT)", () => {
    expect(checkRoleChange(owner, { kind: "create", permissions: [...PRIVILEGED_PERMISSIONS] })).toBeNull();
  });
  it("role editors can grant standing permissions they hold", () => {
    expect(checkRoleChange(manager, { kind: "create", permissions: ["games.read", "games.write"] })).toBeNull();
    expect(checkRoleChange(manager, { kind: "create", permissions: ["games.write_own"] })).toMatch(/games.write_own/);
  });
});

describe("checkUserChange", () => {
  it("denies without users.manage", () => {
    expect(checkUserChange(actor(["games.read"]), target(), { kind: "disable" })).not.toBeNull();
  });
  it("blocks changing your own role, owner flag, status or password", () => {
    const self = target({ id: manager.userId });
    expect(checkUserChange(manager, self, { kind: "role", role: editorRole })).toMatch(/own role/);
    expect(checkUserChange(owner, target({ id: owner.userId, isOwner: true }), { kind: "owner", value: false }, { activeOwnerCount: 3 })).toMatch(/own role/);
    expect(checkUserChange(manager, self, { kind: "disable" })).toMatch(/own account/);
    expect(checkUserChange(manager, self, { kind: "reset_password" })).not.toBeNull();
  });
  it("allows editing your own profile name", () => {
    expect(checkUserChange(manager, target({ id: manager.userId }), { kind: "profile" })).toBeNull();
  });
  it("prevents self-elevation via role assignment", () => {
    expect(checkUserChange(manager, target(), { kind: "role", role: adminRole })).toMatch(/don't have/);
  });
  it("only owners can modify owners or grant owner", () => {
    expect(checkUserChange(manager, target({ isOwner: true }), { kind: "disable" }, { activeOwnerCount: 2 })).toMatch(/Only owners/);
    expect(checkUserChange(manager, target(), { kind: "owner", value: true })).toMatch(/Only owners/);
    expect(checkUserChange(manager, null, { kind: "create", role: editorRole, isOwner: true })).toMatch(/Only owners/);
    expect(checkUserChange(owner, target(), { kind: "owner", value: true })).toBeNull();
    expect(checkUserChange(owner, null, { kind: "create", role: adminRole, isOwner: true })).toBeNull();
  });
  it("keeps at least one active owner", () => {
    expect(checkUserChange(owner, target({ isOwner: true }), { kind: "disable" }, { activeOwnerCount: 1 })).toMatch(/at least one/);
    expect(checkUserChange(owner, target({ isOwner: true }), { kind: "owner", value: false }, { activeOwnerCount: 1 })).toMatch(/at least one/);
    expect(checkUserChange(owner, target({ isOwner: true }), { kind: "disable" }, { activeOwnerCount: 2 })).toBeNull();
  });
  it("rejects no-op status changes", () => {
    expect(checkUserChange(manager, target({ status: "disabled" }), { kind: "disable" })).toMatch(/already/);
    expect(checkUserChange(manager, target(), { kind: "enable" })).toMatch(/already/);
  });
});

describe("checkRoleChange", () => {
  it("cannot create roles with permissions you lack", () => {
    expect(checkRoleChange(manager, { kind: "create", permissions: ["games.read"] })).toBeNull();
    expect(checkRoleChange(manager, { kind: "create", permissions: ["settings.write"] })).toMatch(/settings.write/);
  });
  it("system roles are read-only", () => {
    expect(checkRoleChange(owner, { kind: "update", role: adminRole, permissions: [], actorRoleKey: null })).toMatch(/read-only/);
    expect(checkRoleChange(owner, { kind: "delete", role: adminRole, usersAssigned: 0 })).toMatch(/read-only/);
  });
  it("cannot edit a role that holds permissions you lack, nor your own role", () => {
    const wide = { key: "ops", system: false, permissions: ["settings.write"] as Permission[] };
    expect(checkRoleChange(manager, { kind: "update", role: wide, permissions: [], actorRoleKey: "manager" })).toMatch(/settings.write/);
    const mine = { key: "manager", system: false, permissions: ["users.manage"] as Permission[] };
    expect(checkRoleChange(manager, { kind: "update", role: mine, permissions: ["users.manage", "games.read"], actorRoleKey: "manager" })).toMatch(/assigned to/);
  });
  it("cannot delete a role in use", () => {
    expect(checkRoleChange(manager, { kind: "delete", role: editorRole, usersAssigned: 2 })).toMatch(/assigned to 2/);
    expect(checkRoleChange(manager, { kind: "delete", role: editorRole, usersAssigned: 0 })).toBeNull();
  });
});

describe("passwordProblems", () => {
  it("accepts a strong password", () => {
    expect(passwordProblems("Glacier-Fox-2026x")).toEqual([]);
  });
  it("rejects weak passwords", () => {
    expect(passwordProblems("short1A")).not.toEqual([]);
    expect(passwordProblems("alllowercase123")).not.toEqual([]);
    expect(passwordProblems("MyPassword12345")).toContainEqual(expect.stringMatching(/common/));
    expect(passwordProblems("Jordan-Smith-99", { email: "jordan@example.com" })).toContainEqual(expect.stringMatching(/email/));
    expect(passwordProblems("Blizzard-Rocks-77")).toContainEqual(expect.stringMatching(/brand/));
    expect(passwordProblems("P@ssw0rd123456")).toContainEqual(expect.stringMatching(/common/));
  });
});
