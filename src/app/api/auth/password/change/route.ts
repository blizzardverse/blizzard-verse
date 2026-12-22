import { adminRoute, readJson, json, CSRF_HEADER } from "@/server/http/handler";
import { setSessionCookie } from "@/server/security/session";
import { changePassword, passwordChangeSchema } from "@/server/services/auth";

/** Rotates the session: all old sessions are revoked, this browser gets a new one (and a new CSRF token). */
export const POST = adminRoute(null, async (req, ctx) => {
  const body = await readJson(req, passwordChangeSchema, 4096);
  const fresh = await changePassword(ctx, body.current, body.next, ctx.meta);
  await setSessionCookie(fresh.token);
  return json({ ok: true, csrfToken: fresh.session.csrfToken }, { headers: { [CSRF_HEADER]: fresh.session.csrfToken } });
});
