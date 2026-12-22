import { adminRoute, readJson, json } from "@/server/http/handler";
import { disableMfa, mfaDisableSchema } from "@/server/services/auth";

/** { password, code } — step-up required; refused while MFA is mandatory. */
export const POST = adminRoute(null, async (req, ctx) => {
  const body = await readJson(req, mfaDisableSchema, 2048);
  await disableMfa(ctx, body, ctx.meta);
  return json({ ok: true });
});
