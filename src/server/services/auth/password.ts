import "server-only";
import { z } from "zod";
import { cols } from "@/server/db/collections";
import { ApiError } from "@/server/http/errors";
import type { RequestMeta } from "@/server/http/handler";
import type { AdminSessionDoc, AdminUserDoc } from "@/server/models/types";
import { audit } from "@/server/security/audit";
import { recordSecurityEvent } from "@/server/security/detection";
import { hashPassword, passwordSchema, verifyPassword } from "@/server/security/password";
import { enforce } from "@/server/security/rate-limit";
import { createSession, revokeUserSessions, type AdminContext } from "@/server/security/session";
import { getSiteSettings } from "@/server/services/settings";
import { PASSWORD_HISTORY, passwordPolicyProblems } from "./password-policy";

export const passwordChangeSchema = z.strictObject({ current: z.string().min(1).max(256), next: passwordSchema });

/**
 * Full policy for a new password: base rules, common/breached list, no
 * email/name/brand, and none of the last PASSWORD_HISTORY passwords.
 * Throws a 422 with a `fieldName` error.
 */
export async function assertNewPasswordAllowed(user: Pick<AdminUserDoc, "email" | "name" | "passwordHash" | "passwordHistory">, next: string, fieldName: string): Promise<void> {
  const brandName = (await getSiteSettings()).brandName;
  const problems = passwordPolicyProblems(next, { email: user.email, name: user.name, brandName });
  if (problems.length) throw new ApiError("validation_failed", "Password doesn't meet the policy.", { [fieldName]: problems.join(" ") });
  const recent = [user.passwordHash, ...(user.passwordHistory ?? [])].slice(0, PASSWORD_HISTORY);
  for (const h of recent) {
    if (await verifyPassword(h, next)) {
      throw new ApiError("validation_failed", "Choose a password you haven't used recently.", { [fieldName]: `You can't reuse any of your last ${PASSWORD_HISTORY} passwords.` });
    }
  }
}

/** New passwordHistory after replacing `currentHash` (newest first, capped). */
export function nextPasswordHistory(currentHash: string, history: string[] | undefined): string[] {
  return [currentHash, ...(history ?? [])].slice(0, PASSWORD_HISTORY);
}

/**
 * Changes the signed-in admin's password (current password required), revokes
 * ALL their sessions and returns a new session for the current browser
 * (sessions created before the change are invalid by design).
 */
export async function changePassword(ctx: AdminContext, current: string, next: string, meta: RequestMeta): Promise<{ token: string; session: AdminSessionDoc }> {
  await enforce("auth.login.account", `pwchange:${ctx.user._id.toHexString()}`);
  const users = await cols.adminUsers();
  const user = await users.findOne({ _id: ctx.user._id });
  if (!user) throw new ApiError("unauthorized", "Please sign in.");
  if (!(await verifyPassword(user.passwordHash, current))) {
    await audit({ actorId: user._id, actorEmail: user.email, action: "auth.password.change_failed", ip: meta.ip });
    void recordSecurityEvent({ type: "auth.login.failed", ipHash: meta.ipHash, actorId: user._id, meta: { reason: "password_change_wrong_current" } });
    throw new ApiError("validation_failed", "Current password is incorrect.", { current: "Current password is incorrect." });
  }
  await assertNewPasswordAllowed(user, next, "next");
  const now = new Date();
  await users.updateOne(
    { _id: user._id },
    { $set: { passwordHash: await hashPassword(next), passwordHistory: nextPasswordHistory(user.passwordHash, user.passwordHistory), passwordChangedAt: now, updatedAt: now } },
  );
  await revokeUserSessions(user._id);
  // Created after passwordChangedAt so readSession accepts it.
  await new Promise((r) => setTimeout(r, 5));
  const fresh = await createSession(user._id, { ip: meta.ip, userAgent: meta.userAgent, mfaPending: false });
  await audit({ actorId: user._id, actorEmail: user.email, action: "auth.password.changed", ip: meta.ip });
  void recordSecurityEvent({ type: "auth.password.changed", severity: "info", ipHash: meta.ipHash, actorId: user._id, meta: {} });
  return fresh;
}
