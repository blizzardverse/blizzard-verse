import "server-only";
import { z } from "zod";
import { cols } from "@/server/db/collections";
import { ApiError } from "@/server/http/errors";
import type { RequestMeta } from "@/server/http/handler";
import type { AdminSessionDoc, AdminUserDoc } from "@/server/models/types";
import { audit } from "@/server/security/audit";
import { decryptSecret, encryptSecret, sha256 } from "@/server/security/crypto";
import { recordSecurityEvent } from "@/server/security/detection";
import { hashPassword, verifyPassword } from "@/server/security/password";
import { enforce } from "@/server/security/rate-limit";
import { createSession, markReauthenticated, mfaRequired, revokeSession, revokeUserSessions, type AdminContext } from "@/server/security/session";
import { MAX_MFA_ATTEMPTS } from "@/server/security/session-rules";
import { getSiteSettings } from "@/server/services/settings";
import { generateRecoveryCodes, normalizeRecoveryCode } from "./recovery-codes";
import { generateTotpSecret, otpauthUrl, verifyTotp } from "./totp";

const totpCode = z.string().trim().regex(/^\d{3}\s?\d{3}$/, "Enter the 6-digit code").transform((v) => v.replace(/\s/g, ""));

export const mfaCodeSchema = z.strictObject({ code: totpCode });
/** Second sign-in step: a TOTP code OR a single-use recovery code. */
export const mfaLoginSchema = z.union([
  z.strictObject({ code: totpCode }),
  z.strictObject({ recoveryCode: z.string().trim().min(10).max(16) }),
]);
/** Step-up re-authentication: current password + TOTP code when MFA is enabled. */
export const stepUpSchema = z.strictObject({ password: z.string().min(1).max(256), code: totpCode.optional() });
export const mfaDisableSchema = stepUpSchema;

const INVALID_CODE = "That code is not valid. Try the current code from your authenticator app.";
const EXPIRED = "Your sign-in expired. Please sign in again.";

/**
 * Verifies a TOTP code for a user and atomically records the matched step, so
 * each code (step) can be used at most once — even by concurrent requests.
 */
async function consumeTotp(user: AdminUserDoc, secretB32: string, code: string): Promise<boolean> {
  const step = verifyTotp(secretB32, code, { window: 1, afterStep: user.mfa?.lastUsedStep ?? null });
  if (step === null) return false;
  const res = await (await cols.adminUsers()).updateOne(
    { _id: user._id, $or: [{ "mfa.lastUsedStep": null }, { "mfa.lastUsedStep": { $exists: false } }, { "mfa.lastUsedStep": { $lt: step } }] },
    { $set: { "mfa.lastUsedStep": step } },
  );
  return res.modifiedCount === 1;
}

/** Finds an unused recovery code matching the input and marks it used (atomic, single use). */
async function consumeRecoveryCode(user: AdminUserDoc, input: string): Promise<boolean> {
  const code = normalizeRecoveryCode(input);
  const list = user.mfa?.recoveryCodes ?? [];
  if (!code || !list.length) return false;
  for (const entry of list) {
    if (entry.usedAt) continue;
    if (!(await verifyPassword(entry.hash, code))) continue;
    const res = await (await cols.adminUsers()).updateOne(
      { _id: user._id, "mfa.recoveryCodes": { $elemMatch: { hash: entry.hash, usedAt: null } } },
      { $set: { "mfa.recoveryCodes.$.usedAt": new Date() } },
    );
    return res.modifiedCount === 1;
  }
  return false;
}

async function hashRecoveryCodes(codes: string[]): Promise<{ hash: string; usedAt: Date | null }[]> {
  const out: { hash: string; usedAt: Date | null }[] = [];
  for (const c of codes) out.push({ hash: await hashPassword(normalizeRecoveryCode(c) ?? c), usedAt: null });
  return out;
}

export function remainingRecoveryCodes(user: Pick<AdminUserDoc, "mfa">): number {
  return (user.mfa?.recoveryCodes ?? []).filter((c) => !c.usedAt).length;
}

/**
 * Second sign-in step: pending session + valid TOTP or recovery code → fresh,
 * fully authenticated session (rotation). At most MAX_MFA_ATTEMPTS failures per
 * pending session; then the pending session is revoked.
 */
export async function verifyLoginMfa(input: {
  token: string | null | undefined;
  code?: string;
  recoveryCode?: string;
  meta: RequestMeta;
}): Promise<{ token: string; session: AdminSessionDoc }> {
  if (!input.token || input.token.length > 100) throw new ApiError("unauthorized", EXPIRED);
  const sessions = await cols.adminSessions();
  const pending = await sessions.findOne({ tokenHash: sha256(input.token) });
  if (!pending || !pending.mfaPending || pending.revokedAt || pending.expiresAt.getTime() <= Date.now()) throw new ApiError("unauthorized", EXPIRED);
  await enforce("auth.mfa", pending.userId.toHexString());
  const user = await (await cols.adminUsers()).findOne({ _id: pending.userId });
  if (!user || user.status !== "active" || !user.mfa?.enabled || !user.mfa.secret) {
    await sessions.deleteOne({ _id: pending._id });
    throw new ApiError("unauthorized", EXPIRED);
  }
  const viaRecovery = input.recoveryCode !== undefined;
  const ok = viaRecovery ? await consumeRecoveryCode(user, input.recoveryCode ?? "") : await consumeTotp(user, decryptSecret(user.mfa.secret), input.code ?? "");
  if (!ok) {
    const after = await sessions.findOneAndUpdate({ _id: pending._id }, { $inc: { mfaAttempts: 1 } }, { returnDocument: "after" });
    const attempts = after?.mfaAttempts ?? MAX_MFA_ATTEMPTS;
    await audit({ actorId: user._id, actorEmail: user.email, action: "auth.mfa.failed", meta: { attempts, recovery: viaRecovery }, ip: input.meta.ip });
    void recordSecurityEvent({ type: "auth.mfa.failed", ipHash: input.meta.ipHash, actorId: user._id, meta: { attempts, recovery: viaRecovery } });
    if (attempts >= MAX_MFA_ATTEMPTS) {
      await revokeSession(pending._id, "mfa_attempts_exceeded");
      void recordSecurityEvent({ type: "session.revoked", severity: "medium", ipHash: input.meta.ipHash, actorId: user._id, meta: { reason: "mfa_attempts_exceeded" } });
      throw new ApiError("unauthorized", "Too many incorrect codes. Sign in again.");
    }
    throw new ApiError("unauthorized", viaRecovery ? "That recovery code is not valid or was already used." : INVALID_CODE);
  }
  await sessions.deleteOne({ _id: pending._id });
  const fresh = await createSession(user._id, { ip: input.meta.ip, userAgent: input.meta.userAgent, mfaPending: false });
  await (await cols.adminUsers()).updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
  await audit({ actorId: user._id, actorEmail: user.email, action: "auth.login.success", meta: { mfa: true, recovery: viaRecovery }, ip: input.meta.ip });
  void recordSecurityEvent({ type: "auth.login.success", severity: "info", ipHash: input.meta.ipHash, actorId: user._id, meta: { mfa: true } });
  if (viaRecovery) {
    const remaining = remainingRecoveryCodes((await (await cols.adminUsers()).findOne({ _id: user._id }, { projection: { mfa: 1 } })) ?? { mfa: null });
    await audit({ actorId: user._id, actorEmail: user.email, action: "auth.mfa.recovery_used", meta: { remaining }, ip: input.meta.ip });
    void recordSecurityEvent({ type: "auth.mfa.recovery_used", severity: "medium", ipHash: input.meta.ipHash, actorId: user._id, meta: { remaining } });
  }
  return fresh;
}

/**
 * Step-up re-authentication for sensitive actions (JIT elevation, recovery-code
 * regeneration, MFA disable): current password AND a TOTP code when MFA is on.
 * Refreshes the session's reauthAt on success.
 */
export async function verifyStepUp(ctx: AdminContext, input: { password: string; code?: string | undefined }, meta: RequestMeta): Promise<Date> {
  await enforce("auth.mfa", `stepup:${ctx.user._id.toHexString()}`);
  const user = await (await cols.adminUsers()).findOne({ _id: ctx.user._id });
  if (!user || user.status !== "active") throw new ApiError("unauthorized", "Please sign in.");
  const fail = async (field: "password" | "code", message: string): Promise<never> => {
    await audit({ actorId: user._id, actorEmail: user.email, action: "auth.stepup.failed", meta: { field }, ip: meta.ip });
    void recordSecurityEvent({ type: field === "code" ? "auth.mfa.failed" : "auth.login.failed", ipHash: meta.ipHash, actorId: user._id, meta: { reason: `step_up_${field}` } });
    throw new ApiError("validation_failed", message, { [field]: message });
  };
  if (!(await verifyPassword(user.passwordHash, input.password))) return fail("password", "Password is incorrect.");
  if (user.mfa?.enabled && user.mfa.secret) {
    if (!input.code) return fail("code", "Enter the 6-digit code from your authenticator app.");
    if (!(await consumeTotp(user, decryptSecret(user.mfa.secret), input.code))) return fail("code", INVALID_CODE);
  }
  const at = await markReauthenticated(ctx.session._id);
  ctx.session.reauthAt = at;
  await audit({ actorId: user._id, actorEmail: user.email, action: "auth.stepup", ip: meta.ip });
  return at;
}

/** Starts enrolment: stores a new encrypted secret (not yet enabled) and returns it once for the QR code. */
export async function setupMfa(ctx: AdminContext, meta: RequestMeta): Promise<{ secret: string; otpauthUrl: string }> {
  if (ctx.user.mfa?.enabled) throw new ApiError("conflict", "Two-factor authentication is already enabled.");
  await enforce("auth.mfa", ctx.user._id.toHexString());
  const secret = generateTotpSecret();
  await (await cols.adminUsers()).updateOne(
    { _id: ctx.user._id },
    { $set: { mfa: { enabled: false, secret: encryptSecret(secret), enabledAt: null, lastUsedStep: null, recoveryCodes: [] }, updatedAt: new Date() } },
  );
  await audit({ actorId: ctx.user._id, actorEmail: ctx.user.email, action: "auth.mfa.setup_started", ip: meta.ip });
  const issuer = (await getSiteSettings()).brandName || "BlizzardVerse";
  return { secret, otpauthUrl: otpauthUrl(secret, ctx.user.email, issuer) };
}

/** Enables TOTP after a valid code; returns 10 recovery codes (plaintext shown once). */
export async function enableMfa(ctx: AdminContext, code: string, meta: RequestMeta): Promise<{ recoveryCodes: string[] }> {
  await enforce("auth.mfa", ctx.user._id.toHexString());
  const user = await (await cols.adminUsers()).findOne({ _id: ctx.user._id });
  if (!user?.mfa?.secret) throw new ApiError("bad_request", "Start two-factor setup first.");
  if (user.mfa.enabled) throw new ApiError("conflict", "Two-factor authentication is already enabled.");
  if (!(await consumeTotp(user, decryptSecret(user.mfa.secret), code))) throw new ApiError("validation_failed", INVALID_CODE, { code: INVALID_CODE });
  const codes = generateRecoveryCodes();
  const hashed = await hashRecoveryCodes(codes);
  await (await cols.adminUsers()).updateOne(
    { _id: user._id },
    { $set: { "mfa.enabled": true, "mfa.enabledAt": new Date(), "mfa.recoveryCodes": hashed, updatedAt: new Date() } },
  );
  await revokeUserSessions(user._id, ctx.session._id);
  await markReauthenticated(ctx.session._id);
  await audit({ actorId: user._id, actorEmail: user.email, action: "auth.mfa.enabled", meta: { recoveryCodes: codes.length }, ip: meta.ip });
  return { recoveryCodes: codes };
}

/** Replaces all recovery codes (requires step-up: password + current TOTP). */
export async function regenerateRecoveryCodes(ctx: AdminContext, input: { password: string; code?: string | undefined }, meta: RequestMeta): Promise<{ recoveryCodes: string[] }> {
  if (!ctx.user.mfa?.enabled) throw new ApiError("conflict", "Turn on two-step verification first.");
  await verifyStepUp(ctx, input, meta);
  const codes = generateRecoveryCodes();
  await (await cols.adminUsers()).updateOne({ _id: ctx.user._id }, { $set: { "mfa.recoveryCodes": await hashRecoveryCodes(codes), updatedAt: new Date() } });
  await audit({ actorId: ctx.user._id, actorEmail: ctx.user.email, action: "auth.mfa.recovery_regenerated", meta: { count: codes.length }, ip: meta.ip });
  return { recoveryCodes: codes };
}

/** Turns MFA off (step-up). Refused while the site policy requires MFA. */
export async function disableMfa(ctx: AdminContext, input: { password: string; code?: string | undefined }, meta: RequestMeta): Promise<void> {
  if (mfaRequired(await getSiteSettings())) {
    throw new ApiError("forbidden", "Two-step verification is required for every admin and can't be turned off.");
  }
  await verifyStepUp(ctx, input, meta);
  const user = ctx.user;
  await (await cols.adminUsers()).updateOne({ _id: user._id }, { $set: { mfa: null, updatedAt: new Date() } });
  await revokeUserSessions(user._id, ctx.session._id);
  await audit({ actorId: user._id, actorEmail: user.email, action: "auth.mfa.disabled", ip: meta.ip });
}
