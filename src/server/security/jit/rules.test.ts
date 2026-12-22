import { describe, expect, it } from "vitest";
import { PERMISSIONS, PRIVILEGED_PERMISSIONS, type Permission } from "@/server/models/types";
import { canDecideGrant, canEditGame, canRevokeGrant, checkAll, checkAny, checkPermission, clampMaxMinutes, computePermissions, elevationActive, validateElevationRequest } from "./rules";

const NOW = Date.UTC(2026, 5, 1, 10);
const later = new Date(NOW + 10 * 60_000);
const earlier = new Date(NOW - 1);

describe("computePermissions", () => {
  it("privileged permissions are never standing — owners included", () => {
    const s = computePermissions({ isOwner: true, rolePermissions: [], elevation: null, now: NOW });
    expect(s.grants.size).toBe(PERMISSIONS.length);
    for (const p of PRIVILEGED_PERMISSIONS) expect(s.effective.has(p)).toBe(false);
    expect(s.effective.has("games.write")).toBe(true);
  });
  it("an active elevation adds only granted privileged permissions", () => {
    const s = computePermissions({ isOwner: false, rolePermissions: ["games.read", "settings.write"], elevation: { permissions: ["settings.write", "users.manage"], until: later }, now: NOW });
    expect(s.effective.has("settings.write")).toBe(true);
    expect(s.effective.has("users.manage")).toBe(false); // not in role → ignored
    expect([...s.elevated]).toEqual(["settings.write"]);
  });
  it("an expired elevation grants nothing", () => {
    const s = computePermissions({ isOwner: false, rolePermissions: ["settings.write"], elevation: { permissions: ["settings.write"], until: earlier }, now: NOW });
    expect(s.effective.has("settings.write")).toBe(false);
    expect(elevationActive({ permissions: ["settings.write"], until: earlier }, NOW)).toBe(false);
    expect(elevationActive({ permissions: ["settings.write"], until: later }, NOW)).toBe(true);
  });
  it("ignores unknown permission strings from the database", () => {
    const s = computePermissions({ isOwner: false, rolePermissions: ["games.read", "bogus" as Permission], elevation: null, now: NOW });
    expect([...s.grants]).toEqual(["games.read"]);
  });
});

describe("checkPermission / checkAll / checkAny", () => {
  const sets = computePermissions({ isOwner: false, rolePermissions: ["games.read", "games.delete"], elevation: null, now: NOW });
  it("asks for elevation when the role grants a privileged permission", () => {
    expect(checkPermission(sets, "games.read")).toEqual({ ok: true });
    expect(checkPermission(sets, "games.delete")).toEqual({ ok: false, reason: "elevation_required", permission: "games.delete" });
    expect(checkPermission(sets, "users.manage")).toEqual({ ok: false, reason: "forbidden", permission: "users.manage" });
  });
  it("forbidden wins over elevation in checkAll; any passing permission wins in checkAny", () => {
    expect(checkAll(sets, ["games.delete", "users.manage"])).toMatchObject({ reason: "forbidden" });
    expect(checkAll(sets, ["games.read", "games.delete"])).toMatchObject({ reason: "elevation_required" });
    expect(checkAny(sets, ["users.manage", "games.read"])).toEqual({ ok: true });
    expect(checkAny(sets, ["users.manage", "games.delete"])).toMatchObject({ reason: "elevation_required" });
  });
});

describe("validateElevationRequest", () => {
  const grants = new Set<Permission>(["games.read", "settings.write", "audit.read"]);
  it("accepts a valid request", () => {
    expect(validateElevationRequest({ permissions: ["settings.write"], minutes: 15, reason: "Rotate embed allowlist" }, grants, 30)).toEqual({});
  });
  it("rejects permissions outside the role, non-privileged ones, bad durations and reasons", () => {
    expect(validateElevationRequest({ permissions: ["users.manage"], minutes: 15, reason: "need it now" }, grants, 30)).toHaveProperty("permissions");
    expect(validateElevationRequest({ permissions: ["games.read"], minutes: 15, reason: "need it now" }, grants, 30)).toHaveProperty("permissions");
    expect(validateElevationRequest({ permissions: [], minutes: 15, reason: "need it now" }, grants, 30)).toHaveProperty("permissions");
    expect(validateElevationRequest({ permissions: ["audit.read"], minutes: 31, reason: "need it now" }, grants, 30)).toHaveProperty("minutes");
    expect(validateElevationRequest({ permissions: ["audit.read"], minutes: 4, reason: "need it now" }, grants, 30)).toHaveProperty("minutes");
    expect(validateElevationRequest({ permissions: ["audit.read"], minutes: 10, reason: " ok " }, grants, 30)).toHaveProperty("reason");
    expect(validateElevationRequest({ permissions: ["audit.read"], minutes: 10, reason: "x".repeat(301) }, grants, 30)).toHaveProperty("reason");
  });
  it("clamps the configured maximum", () => {
    expect(clampMaxMinutes(1)).toBe(5);
    expect(clampMaxMinutes(10_000)).toBe(240);
    expect(clampMaxMinutes(Number.NaN)).toBe(30);
  });
});

describe("approval and revocation", () => {
  const approverSets = (elevated: boolean) =>
    computePermissions({ isOwner: false, rolePermissions: ["users.manage", "security.manage"], elevation: elevated ? { permissions: ["users.manage", "security.manage"], until: later } : null, now: NOW });
  const grant = { userId: "u1", status: "pending" };
  it("needs a different admin with elevated users.manage", () => {
    expect(canDecideGrant({ userId: "u2", sets: approverSets(true) }, grant)).toBeNull();
    expect(canDecideGrant({ userId: "u1", sets: approverSets(true) }, grant)).toMatch(/own/);
    expect(canDecideGrant({ userId: "u2", sets: approverSets(false) }, grant)).toBe("elevation_required");
    expect(canDecideGrant({ userId: "u2", sets: approverSets(true) }, { userId: "u1", status: "active" })).toMatch(/no longer pending/);
  });
  it("own grants can always be dropped; others' need elevated security.manage", () => {
    const none = computePermissions({ isOwner: false, rolePermissions: [], elevation: null, now: NOW });
    expect(canRevokeGrant({ userId: "u1", sets: none }, { userId: "u1", status: "active" })).toBeNull();
    expect(canRevokeGrant({ userId: "u2", sets: none }, { userId: "u1", status: "active" })).toMatch(/permission/);
    expect(canRevokeGrant({ userId: "u2", sets: approverSets(false) }, { userId: "u1", status: "active" })).toBe("elevation_required");
    expect(canRevokeGrant({ userId: "u2", sets: approverSets(true) }, { userId: "u1", status: "active" })).toBeNull();
    expect(canRevokeGrant({ userId: "u1", sets: none }, { userId: "u1", status: "expired" })).toMatch(/ended/);
  });
});

describe("canEditGame", () => {
  const me = "a".repeat(24);
  const other = "b".repeat(24);
  it("games.write edits any game", () => {
    expect(canEditGame({ userId: me, permissions: new Set<Permission>(["games.write"]) }, { createdBy: other })).toBe(true);
  });
  it("games.write_own edits only own games", () => {
    const actor = { userId: me, permissions: new Set<Permission>(["games.write_own"]) };
    expect(canEditGame(actor, { createdBy: me })).toBe(true);
    expect(canEditGame(actor, { createdBy: { toString: () => me } })).toBe(true);
    expect(canEditGame(actor, { createdBy: other })).toBe(false);
    expect(canEditGame(actor, { createdBy: null })).toBe(false);
    expect(canEditGame(actor, {})).toBe(false);
  });
  it("no write permission → no edit", () => {
    expect(canEditGame({ userId: me, permissions: new Set<Permission>(["games.read"]) }, { createdBy: me })).toBe(false);
  });
});
