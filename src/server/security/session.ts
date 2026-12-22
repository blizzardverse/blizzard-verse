import "server-only";
import { ObjectId } from "mongodb";
import { cookies, headers } from "next/headers";
import { isProduction, secureCookies } from "@/config/env";
import { cols } from "@/server/db/collections";
import type { AdminRoleDoc, AdminSessionDoc, AdminUserDoc, Permission, PrivilegedPermission, SiteSettings } from "@/server/models/types";
import { recordSecurityEvent } from "@/server/security/detection";
import { getSiteSettings } from "@/server/services/settings";
import { audit } from "./audit";
import { anonHash, randomToken, sha256 } from "./crypto";
import { clientIp } from "./ip";
import { computePermissions } from "./jit/rules";
import { ABSOLUTE_MS, IDLE_MS, ROTATION_GRACE_MS, classifyToken, isExpired, nextExpiry, uaMatches } from "./session-rules";

export { ABSOLUTE_MS, IDLE_MS, ROTATE_MS, ROTATION_GRACE_MS } from "./session-rules";

/**
 * Server-side admin sessions. The cookie holds an opaque random token; the
 * database stores only its SHA-256, so a DB leak doesn't yield live sessions.
 *
 *  - idle 30 min / absolute 8 h (session-rules.ts)
 *  - the token rotates every 10 min inside admin route handlers (rotateSession);
 *    the previous token is accepted for a 60 s grace window, and replaying it
 *    later is treated as theft: `session.anomaly` + the session is revoked
 *  - bound to a keyed hash of the user agent; a mismatch is an anomaly and,
 *    with settings.security.autoResponse.revokeSessionsOnHijack (default), revokes it
 *  - privileged permissions only through an active JIT elevation (jit/)
 *  - admins without TOTP get a restricted session while MFA is required
 */
const TOUCH_INTERVAL_MS = 60 * 1000;

export function sessionCookieName(): string {
  // __Host- prefix forces Secure + Path=/ + no Domain, so subdomains (like the
  // game origin) can never set or read it.
  return secureCookies() ? "__Host-bv_admin" : "bv_admin";
}

export interface AdminContext {
  session: AdminSessionDoc;
  user: AdminUserDoc;
  role: AdminRoleDoc | null;
  /** Effective permissions: standing (non-privileged) grants + currently elevated privileged ones. */
  permissions: ReadonlySet<Permission>;
  /** Everything the role/owner flag allows, privileged included (eligible for elevation). */
  grants: ReadonlySet<Permission>;
  /** Privileged permissions active through the session's JIT elevation. */
  elevated: ReadonlySet<PrivilegedPermission>;
  /** MFA is required by policy and the admin hasn't enrolled TOTP: restricted session. */
  mfaEnrollmentRequired: boolean;
  /** The request presented the current token (rotation allowed) or the previous one within the grace window. */
  tokenMatch: "current" | "previous_in_grace";
}

/** Keyed (HMAC) hash of the user agent for session binding — the raw UA is kept separately for the UI only. */
export function uaHash(userAgent: string | null | undefined): string {
  return anonHash(`ua:${(userAgent ?? "").slice(0, 300)}`);
}

export function ipHashOf(ip: string | null | undefined): string | null {
  return ip ? anonHash(`ip:${ip}`) : null;
}

/** MFA policy: required when configured, and always in production. */
export function mfaRequired(settings: Pick<SiteSettings, "security">): boolean {
  return isProduction() || settings.security.requireMfa !== false;
}

export async function createSession(
  userId: ObjectId,
  opts: { ip?: string | null; userAgent?: string | null; mfaPending: boolean; reauth?: boolean },
): Promise<{ token: string; session: AdminSessionDoc }> {
  const token = randomToken(32);
  const now = new Date();
  const session: AdminSessionDoc = {
    _id: new ObjectId(),
    tokenHash: sha256(token),
    userId,
    csrfToken: randomToken(24),
    createdAt: now,
    lastSeenAt: now,
    expiresAt: new Date(now.getTime() + (opts.mfaPending ? 10 * 60 * 1000 : IDLE_MS)),
    ip: opts.ip ?? null,
    userAgent: opts.userAgent?.slice(0, 300) ?? null,
    mfaPending: opts.mfaPending,
    revokedAt: null,
    rotatedAt: now,
    previousTokenHash: null,
    previousTokenValidUntil: null,
    previousCsrfToken: null,
    uaHash: uaHash(opts.userAgent),
    ipHash: ipHashOf(opts.ip),
    reauthAt: opts.mfaPending ? null : opts.reauth === false ? null : now,
    elevation: null,
    mfaAttempts: 0,
  };
  await (await cols.adminSessions()).insertOne(session);
  return { token, session };
}

const COOKIE_BASE = { httpOnly: true, sameSite: "strict" as const, path: "/" };

export async function setSessionCookie(token: string): Promise<void> {
  const jar = await cookies();
  jar.set(sessionCookieName(), token, { ...COOKIE_BASE, secure: secureCookies(), maxAge: Math.floor(ABSOLUTE_MS / 1000) });
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookies();
  jar.set(sessionCookieName(), "", { ...COOKIE_BASE, secure: secureCookies(), maxAge: 0 });
}

/** Ends an elevation tied to a session that is going away (logout, revocation). */
async function endElevationsOfSessions(filter: { _id: ObjectId } | { userId: ObjectId; _id?: { $ne: ObjectId } }, reason: string): Promise<void> {
  const sessions = await cols.adminSessions();
  const docs = await sessions.find({ ...filter, elevation: { $ne: null } }, { projection: { elevation: 1, userId: 1 } }).limit(200).toArray();
  if (!docs.length) return;
  const grantIds = docs.map((d) => d.elevation?.grantId).filter((g): g is ObjectId => g instanceof ObjectId);
  if (!grantIds.length) return;
  await (await cols.elevationGrants()).updateMany({ _id: { $in: grantIds }, status: "active" }, { $set: { status: "revoked", decidedAt: new Date() } });
  for (const d of docs) {
    void recordSecurityEvent({ type: "jit.revoked", actorId: d.userId, meta: { reason, grantId: d.elevation?.grantId.toHexString() ?? null } });
    await audit({ actorId: d.userId, action: "jit.revoked", targetType: "elevation", targetId: d.elevation?.grantId ?? null, meta: { reason } });
  }
}

export async function revokeSession(sessionId: ObjectId, reason = "logout"): Promise<void> {
  await endElevationsOfSessions({ _id: sessionId }, reason);
  await (await cols.adminSessions()).deleteOne({ _id: sessionId });
}

/** Revoke every session of a user (password change, role change, disable). */
export async function revokeUserSessions(userId: ObjectId, exceptSessionId?: ObjectId): Promise<number> {
  const filter = exceptSessionId ? { userId, _id: { $ne: exceptSessionId } } : { userId };
  await endElevationsOfSessions(filter, "sessions_revoked");
  const res = await (await cols.adminSessions()).deleteMany(filter);
  return res.deletedCount;
}

/**
 * Ends every active/pending elevation of a user (all sessions) — for automatic
 * responses (B) and admin actions. Returns the number of grants ended.
 */
export async function revokeUserElevations(userId: ObjectId, reason: string, revokedBy: ObjectId | null = null): Promise<number> {
  const grants = await cols.elevationGrants();
  const docs = await grants.find({ userId, status: { $in: ["active", "pending"] } }, { projection: { _id: 1 } }).limit(100).toArray();
  if (!docs.length) return 0;
  const ids = docs.map((d) => d._id);
  const res = await grants.updateMany({ _id: { $in: ids }, status: { $in: ["active", "pending"] } }, { $set: { status: "revoked", revokedBy, decidedAt: new Date() } });
  await (await cols.adminSessions()).updateMany({ userId, "elevation.grantId": { $in: ids } }, { $set: { elevation: null } });
  void recordSecurityEvent({ type: "jit.revoked", actorId: userId, meta: { reason, count: res.modifiedCount } });
  await audit({ actorId: revokedBy ?? userId, action: "jit.revoked", targetType: "admin_user", targetId: userId, meta: { reason, count: res.modifiedCount } });
  return res.modifiedCount;
}

/** Revokes a session because of a detected anomaly and reports it. */
async function revokeForAnomaly(session: AdminSessionDoc, reason: string, ipHash: string | null): Promise<void> {
  await revokeSession(session._id, `anomaly:${reason}`);
  void recordSecurityEvent({ type: "session.revoked", severity: "high", actorId: session.userId, ipHash, meta: { reason } });
  await audit({ actorId: session.userId, action: "auth.session.revoked", targetType: "session", targetId: session._id, meta: { reason } });
}

async function requestFingerprint(): Promise<{ ua: string; ip: string; ipHash: string }> {
  const h = await headers();
  const ip = clientIp(h);
  return { ua: (h.get("user-agent") ?? "").slice(0, 300), ip, ipHash: anonHash(`ip:${ip}`) };
}

/** Clears an elevation whose end time passed, once (atomic), and records the expiry. */
async function expireElevation(session: AdminSessionDoc): Promise<void> {
  const e = session.elevation;
  if (!e) return;
  const res = await (await cols.adminSessions()).updateOne({ _id: session._id, "elevation.grantId": e.grantId }, { $set: { elevation: null } });
  session.elevation = null;
  if (res.modifiedCount !== 1) return;
  await (await cols.elevationGrants()).updateOne({ _id: e.grantId, status: "active" }, { $set: { status: "expired" } });
  void recordSecurityEvent({ type: "jit.expired", severity: "info", actorId: session.userId, meta: { grantId: e.grantId.toHexString(), permissions: e.permissions.join(",") } });
  await audit({ actorId: session.userId, action: "jit.expired", targetType: "elevation", targetId: e.grantId, meta: { permissions: e.permissions.join(",") } });
}

/**
 * Resolve the current admin from the session cookie. Returns null for no,
 * expired, revoked, anomalous or MFA-pending sessions (unless allowMfaPending)
 * and for disabled users. Slides the idle expiry, capped by the absolute lifetime.
 */
export async function readSession(opts: { allowMfaPending?: boolean } = {}): Promise<AdminContext | null> {
  const jar = await cookies();
  const token = jar.get(sessionCookieName())?.value;
  if (!token || token.length > 100) return null;
  const presented = sha256(token);
  const sessions = await cols.adminSessions();
  const session = await sessions.findOne({ $or: [{ tokenHash: presented }, { previousTokenHash: presented }] });
  if (!session || session.revokedAt) return null;
  const now = Date.now();
  const fp = await requestFingerprint();

  const match = classifyToken(session, presented, now);
  if (match === "none") return null;
  if (match === "previous_replayed") {
    void recordSecurityEvent({ type: "session.anomaly", severity: "high", actorId: session.userId, ipHash: fp.ipHash, meta: { reason: "rotated_token_reuse" } });
    await revokeForAnomaly(session, "rotated_token_reuse", fp.ipHash);
    return null;
  }
  if (isExpired(session, now)) {
    await revokeSession(session._id, "expired");
    return null;
  }

  const settings = await getSiteSettings();

  if (!uaMatches(session.uaHash, uaHash(fp.ua))) {
    void recordSecurityEvent({ type: "session.anomaly", severity: "high", actorId: session.userId, ipHash: fp.ipHash, meta: { reason: "user_agent_changed" } });
    if (settings.security.autoResponse.revokeSessionsOnHijack !== false) {
      await revokeForAnomaly(session, "user_agent_changed", fp.ipHash);
      return null;
    }
  }
  if (session.mfaPending && !opts.allowMfaPending) return null;

  const user = await (await cols.adminUsers()).findOne({ _id: session.userId });
  if (!user || user.status !== "active") return null;
  // Sessions issued before the last password change are invalid.
  if (user.passwordChangedAt.getTime() > session.createdAt.getTime() + 1000) {
    await revokeSession(session._id, "password_changed");
    return null;
  }
  const role = await (await cols.adminRoles()).findOne({ _id: user.roleId });

  if (session.elevation && session.elevation.until.getTime() <= now) await expireElevation(session);

  if (now - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    const set: Partial<AdminSessionDoc> = { lastSeenAt: new Date(now), expiresAt: nextExpiry(session.createdAt, now) };
    // Keep the newest network location (hashed) for the account's session list / detection.
    if (fp.ipHash !== session.ipHash) set.ipHash = fp.ipHash;
    await sessions.updateOne({ _id: session._id }, { $set: set });
  }

  const sets = computePermissions({ isOwner: user.isOwner, rolePermissions: role?.permissions, elevation: session.elevation, now });
  return {
    session,
    user,
    role,
    permissions: sets.effective,
    grants: sets.grants,
    elevated: sets.elevated,
    mfaEnrollmentRequired: !session.mfaPending && mfaRequired(settings) && user.mfa?.enabled !== true,
    tokenMatch: match,
  };
}

/**
 * Rotates the cookie token and CSRF token (route handlers only — server
 * components can't set cookies). The previous token/CSRF stay valid for
 * ROTATION_GRACE_MS. Returns the new CSRF token, or null when another request
 * rotated concurrently. Elevation, reauthAt and binding are kept.
 */
export async function rotateSession(ctx: AdminContext): Promise<{ csrfToken: string } | null> {
  if (ctx.tokenMatch !== "current") return null;
  const token = randomToken(32);
  const csrfToken = randomToken(24);
  const now = new Date();
  const res = await (await cols.adminSessions()).updateOne(
    { _id: ctx.session._id, tokenHash: ctx.session.tokenHash },
    {
      $set: {
        tokenHash: sha256(token),
        previousTokenHash: ctx.session.tokenHash,
        previousTokenValidUntil: new Date(now.getTime() + ROTATION_GRACE_MS),
        previousCsrfToken: ctx.session.csrfToken,
        csrfToken,
        rotatedAt: now,
      },
    },
  );
  if (res.modifiedCount !== 1) return null;
  await setSessionCookie(token);
  return { csrfToken };
}

/** Records a successful step-up (password + TOTP) on the session. */
export async function markReauthenticated(sessionId: ObjectId): Promise<Date> {
  const now = new Date();
  await (await cols.adminSessions()).updateOne({ _id: sessionId }, { $set: { reauthAt: now } });
  return now;
}
