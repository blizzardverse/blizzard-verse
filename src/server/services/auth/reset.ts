import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { env } from "@/config/env";
import { cols } from "@/server/db/collections";
import { ApiError } from "@/server/http/errors";
import type { RequestMeta } from "@/server/http/handler";
import { logger } from "@/server/logger";
import { audit } from "@/server/security/audit";
import { randomToken, sha256 } from "@/server/security/crypto";
import { hashPassword, passwordSchema } from "@/server/security/password";
import { enforce } from "@/server/security/rate-limit";
import { revokeUserSessions } from "@/server/security/session";
import { sendEmail } from "@/server/services/email";
import { emailHash, normalizeEmail } from "./login";
import { assertNewPasswordAllowed, nextPasswordHistory } from "./password";
import { recordSecurityEvent } from "@/server/security/detection";

export const RESET_TTL_MS = 30 * 60 * 1000;
/** Admin UI page that reads ?token= and posts to /api/auth/password-reset/confirm. */
export const RESET_PATH = "/admin/reset-password";

export const resetRequestSchema = z.strictObject({ email: z.string().trim().min(1).max(254) });
export const resetConfirmSchema = z.strictObject({ token: z.string().min(20).max(200), password: passwordSchema });

const INVALID_TOKEN = "This reset link is invalid or has expired. Request a new one.";

/**
 * Always resolves (the route always answers 200) so the response never
 * reveals whether an account exists. Only the SHA-256 of the token is stored.
 */
export async function requestPasswordReset(rawEmail: string, meta: RequestMeta): Promise<void> {
  await enforce("auth.reset.ip", meta.ipHash);
  const email = normalizeEmail(rawEmail);
  const limited = await enforce("auth.reset.ip", `email:${emailHash(email)}`).then(
    () => false,
    () => true,
  );
  if (limited) return;
  const user = await (await cols.adminUsers()).findOne({ email });
  if (!user || user.status !== "active") {
    await audit({ action: "auth.reset.requested", meta: { known: false, emailHash: emailHash(email) }, ip: meta.ip });
    return;
  }
  const resets = await cols.passwordResets();
  await resets.deleteMany({ userId: user._id, usedAt: null });
  const token = randomToken(32);
  const now = new Date();
  await resets.insertOne({ _id: new ObjectId(), tokenHash: sha256(token), userId: user._id, expiresAt: new Date(now.getTime() + RESET_TTL_MS), usedAt: null, createdAt: now });
  await audit({ actorId: user._id, actorEmail: user.email, action: "auth.reset.requested", meta: { known: true }, ip: meta.ip });
  void recordSecurityEvent({ type: "auth.reset.requested", severity: "info", ipHash: meta.ipHash, actorId: user._id, meta: {} });
  const link = `${env().APP_URL.replace(/\/$/, "")}${RESET_PATH}?token=${encodeURIComponent(token)}`;
  // Not awaited: keeps response timing independent of the email provider.
  void sendEmail({
    to: user.email,
    subject: "Reset your BlizzardVerse admin password",
    text: `Someone (hopefully you) asked to reset the password for this admin account.\n\nOpen this link within 30 minutes to choose a new password:\n${link}\n\nIf you didn't ask for this, you can ignore this email; your password stays the same.`,
  }).catch((err: unknown) => logger.error("reset_email_failed", { error: err instanceof Error ? err.message : "unknown" }));
}

export async function confirmPasswordReset(token: string, password: string, meta: RequestMeta): Promise<void> {
  await enforce("auth.reset.ip", `confirm:${meta.ipHash}`);
  const now = new Date();
  const resets = await cols.passwordResets();
  const tokenHash = sha256(token);
  // Check the policy BEFORE consuming the token so a rejected password doesn't burn the link.
  const peek = await resets.findOne({ tokenHash, usedAt: null, expiresAt: { $gt: now } });
  if (!peek) throw new ApiError("bad_request", INVALID_TOKEN);
  const users = await cols.adminUsers();
  const user = await users.findOne({ _id: peek.userId });
  if (!user || user.status !== "active") throw new ApiError("bad_request", INVALID_TOKEN);
  await assertNewPasswordAllowed(user, password, "password");
  const doc = await resets.findOneAndUpdate({ _id: peek._id, usedAt: null, expiresAt: { $gt: now } }, { $set: { usedAt: now } });
  if (!doc) throw new ApiError("bad_request", INVALID_TOKEN);
  await users.updateOne(
    { _id: user._id },
    {
      $set: {
        passwordHash: await hashPassword(password),
        passwordHistory: nextPasswordHistory(user.passwordHash, user.passwordHistory),
        passwordChangedAt: now,
        failedLogins: 0,
        lockedUntil: null,
        updatedAt: now,
      },
    },
  );
  await revokeUserSessions(user._id);
  await resets.deleteMany({ userId: user._id, usedAt: null });
  await audit({ actorId: user._id, actorEmail: user.email, action: "auth.reset.completed", ip: meta.ip });
  void recordSecurityEvent({ type: "auth.password.changed", severity: "low", ipHash: meta.ipHash, actorId: user._id, meta: { via: "reset" } });
}
