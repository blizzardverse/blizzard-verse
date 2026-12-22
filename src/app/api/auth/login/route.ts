import { publicRoute, readJson, json } from "@/server/http/handler";
import { setSessionCookie } from "@/server/security/session";
import { currentSessionToken, login, loginBodySchema } from "@/server/services/auth";

export const POST = publicRoute(async (req, meta) => {
  const body = await readJson(req, loginBodySchema, 4 * 1024);
  const res = await login({ email: body.email, password: body.password, meta, currentToken: await currentSessionToken() });
  await setSessionCookie(res.token);
  return json({ mfaRequired: res.mfaRequired }, { headers: { "Cache-Control": "no-store" } });
});
