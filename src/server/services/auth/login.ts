import "server-only";
import { z } from "zod";
import { cols } from "@/server/db/collections";
import { ApiError } from "@/server/http/errors";
import type { RequestMeta } from "@/server/http/handler";
import type { AdminSessionDoc, AdminUserDoc } from "@/server/models/types";
import { recordSecurityEvent } from "@/server/security/detection";
import { audit } from "@/server/security/audit";
import { anonHash, sha256 } from "@/server/security/crypto";
import { dummyPasswordHash, verifyPassword } from "@/server/security/password";
import { enforce, resetLimit } from "@/server/security/rate-limit";
import { createSession, revokeSession } from "@/server/security/session";
import { assertNoBackoff, clearFailures, recordFailure, trackCredentialAttempt } from "./attempts";

export const MAX_FAILED_LOGINS = 10;
export const LOCKOUT_MS = 15 * 60 * 1000;
export const GENERIC_LOGIN_ERROR = "Invalid email or password.";

export const loginBodySchema = z.strictObject({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(256),
});

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function emailHash(email: string): string {
  return anonHash(`email:${normalizeEmail(email)}`);
}

/** Revoke the session identified by a raw cookie token (if any). */
export async function revokeSessionToken(token: string | null | undefined): Promise<void> {
  if (!token || token.length > 100) return;
  const s = await (await cols.adminSessions()).findOne({ tokenHash: sha256(token) }, { projection: { _id: 1 } });
  if (s) await revokeSession(s._id, "replaced");
}

export interface LoginResult {
  token: string;
  session: AdminSessionDoc;
  mfaRequired: boolean;
}

/**
 * Password step of admin sign-in.
 *  - per-IP and per-account (email hash) rate limits
 *  - unknown users still pay the argon2 cost (dummy hash) → no timing oracle
 *  - one generic error for every failure → no account enumeration
 *  - temporary lockout after MAX_FAILED_LOGINS consecutive failures
 *  - always a NEW session (the previous cookie session is revoked)
 *  - exponential per-account backoff + credential-stuffing detection (attempts.ts)
 */
export async function login(input: { email: string; password: string; meta: RequestMeta; currentToken?: string | null }): Promise<LoginResult> {
  const email = normalizeEmail(input.email);
  const eHash = emailHash(email);
  await enforce("auth.login.ip", input.meta.ipHash);
  await enforce("auth.login.account", eHash);
  await assertNoBackoff(eHash);
  void trackCredentialAttempt(input.meta.ipHash, eHash);
  const failed = async (reason: string, actorId: AdminUserDoc["_id"] | null = null) => {
    const n = await recordFailure(eHash);
    void recordSecurityEvent({ type: "auth.login.failed", ipHash: input.meta.ipHash, actorId, meta: { reason, accountHash: eHash, consecutive: n } });
  };

  const users = await cols.adminUsers();
  const user = await users.findOne({ email });
  const now = new Date();

  if (!user) {
    await verifyPassword(await dummyPasswordHash(), input.password);
    await audit({ action: "auth.login.failed", meta: { reason: "unknown_account", emailHash: eHash }, ip: input.meta.ip });
    await failed("unknown_account");
    throw new ApiError("unauthorized", GENERIC_LOGIN_ERROR);
  }

  const ok = await verifyPassword(user.passwordHash, input.password);
  const locked = !!user.lockedUntil && user.lockedUntil.getTime() > now.getTime();

  if (locked || user.status !== "active") {
    await audit({
      actorId: user._id,
      actorEmail: user.email,
      action: locked ? "auth.login.locked" : "auth.login.failed",
      meta: { reason: locked ? "locked" : "disabled" },
      ip: input.meta.ip,
    });
    await failed(locked ? "locked" : "disabled", user._id);
    throw new ApiError("unauthorized", GENERIC_LOGIN_ERROR);
  }

  if (!ok) {
    const updated = await users.findOneAndUpdate({ _id: user._id }, { $inc: { failedLogins: 1 } }, { returnDocument: "after" });
    const failures = updated?.failedLogins ?? user.failedLogins + 1;
    if (failures >= MAX_FAILED_LOGINS) {
      await users.updateOne({ _id: user._id }, { $set: { lockedUntil: new Date(now.getTime() + LOCKOUT_MS), failedLogins: 0 } });
      await audit({ actorId: user._id, actorEmail: user.email, action: "auth.account.locked", meta: { minutes: LOCKOUT_MS / 60000 }, ip: input.meta.ip });
      void recordSecurityEvent({ type: "auth.account.locked", severity: "medium", ipHash: input.meta.ipHash, actorId: user._id, meta: { minutes: LOCKOUT_MS / 60000, accountHash: eHash } });
    }
    await failed("bad_password", user._id);
    await audit({ actorId: user._id, actorEmail: user.email, action: "auth.login.failed", meta: { reason: "bad_password", failures }, ip: input.meta.ip });
    throw new ApiError("unauthorized", GENERIC_LOGIN_ERROR);
  }

  await revokeSessionToken(input.currentToken);
  const mfaRequired = user.mfa?.enabled === true && !!user.mfa.secret;
  const { token, session } = await createSession(user._id, { ip: input.meta.ip, userAgent: input.meta.userAgent, mfaPending: mfaRequired });
  await users.updateOne(
    { _id: user._id },
    { $set: { failedLogins: 0, lockedUntil: null, ...(mfaRequired ? {} : { lastLoginAt: now }) } },
  );
  await resetLimit("auth.login.account", eHash).catch(() => undefined);
  await clearFailures(eHash);
  if (!mfaRequired) void recordSecurityEvent({ type: "auth.login.success", severity: "info", ipHash: input.meta.ipHash, actorId: user._id, meta: { mfa: false } });
  await audit({ actorId: user._id, actorEmail: user.email, action: mfaRequired ? "auth.login.password_ok_mfa_pending" : "auth.login.success", ip: input.meta.ip });
  return { token, session, mfaRequired };
}
