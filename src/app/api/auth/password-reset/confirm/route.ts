import { publicRoute, readJson, json } from "@/server/http/handler";
import { clearSessionCookie } from "@/server/security/session";
import { confirmPasswordReset, resetConfirmSchema } from "@/server/services/auth";

export const POST = publicRoute(async (req, meta) => {
  const body = await readJson(req, resetConfirmSchema, 4096);
  await confirmPasswordReset(body.token, body.password, meta);
  await clearSessionCookie();
  return json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
});
