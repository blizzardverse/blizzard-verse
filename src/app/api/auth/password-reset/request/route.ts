import { publicRoute, readJson, json } from "@/server/http/handler";
import { requestPasswordReset, resetRequestSchema } from "@/server/services/auth";

const MESSAGE = "If an account exists for that email, we've sent a link to reset the password.";

/** Always 200 with the same body (unless the caller is rate limited). */
export const POST = publicRoute(async (req, meta) => {
  const body = await readJson(req, resetRequestSchema, 2048);
  await requestPasswordReset(body.email, meta);
  return json({ ok: true, message: MESSAGE }, { headers: { "Cache-Control": "no-store" } });
});
