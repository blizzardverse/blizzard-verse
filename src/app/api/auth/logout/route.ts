import { publicRoute, json } from "@/server/http/handler";
import { audit } from "@/server/security/audit";
import { clearSessionCookie, readSession, revokeSession } from "@/server/security/session";
import { currentSessionToken, revokeSessionToken } from "@/server/services/auth";

/**
 * Revokes the session server-side (also MFA-pending ones; ends any JIT
 * elevation) and clears the cookie. Same-origin enforced by publicRoute.
 * Clear-Site-Data wipes cached admin responses — NOT "storage", because
 * players' favorites/history live in localStorage on the same origin.
 */
export const POST = publicRoute(async (_req, meta) => {
  const ctx = await readSession({ allowMfaPending: true });
  if (ctx) {
    await revokeSession(ctx.session._id, "logout");
    await audit({ actorId: ctx.user._id, actorEmail: ctx.user.email, action: "auth.logout", ip: meta.ip });
  } else {
    await revokeSessionToken(await currentSessionToken());
  }
  await clearSessionCookie();
  return json({ ok: true }, { headers: { "Cache-Control": "no-store", "Clear-Site-Data": '"cache"' } });
});
