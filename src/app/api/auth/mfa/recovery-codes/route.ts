import { adminRoute, readJson, json } from "@/server/http/handler";
import { regenerateRecoveryCodes, stepUpSchema } from "@/server/services/auth";

/** Regenerate recovery codes: { password, code } step-up; returns { recoveryCodes } once. Old codes stop working. */
export const POST = adminRoute(null, async (req, ctx) => {
  const body = await readJson(req, stepUpSchema, 2048);
  return json(await regenerateRecoveryCodes(ctx, body, ctx.meta));
});
