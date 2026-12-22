import { publicRoute, readJson, json } from "@/server/http/handler";
import { setSessionCookie } from "@/server/security/session";
import { currentSessionToken, mfaLoginSchema, verifyLoginMfa } from "@/server/services/auth";

/** Second sign-in step: { code } (TOTP) or { recoveryCode } (single use). Session is MFA-pending, so this can't use adminRoute. */
export const POST = publicRoute(async (req, meta) => {
  const body = await readJson(req, mfaLoginSchema, 1024);
  const res = await verifyLoginMfa({ token: await currentSessionToken(), ...body, meta });
  await setSessionCookie(res.token);
  return json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
});
