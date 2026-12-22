import { adminRoute, readJson, json } from "@/server/http/handler";
import { enableMfa, mfaCodeSchema } from "@/server/services/auth";

/** Returns { recoveryCodes } exactly once (never stored in plaintext). */
export const POST = adminRoute(null, async (req, ctx) => {
  const body = await readJson(req, mfaCodeSchema, 1024);
  return json(await enableMfa(ctx, body.code, ctx.meta));
});
