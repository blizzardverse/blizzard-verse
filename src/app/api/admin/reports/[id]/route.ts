import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { actOnReport } from "@/server/services/admin/moderation";

type P = { id: string };
/** { status: resolved | dismissed | open, note? } */
export const PATCH = adminRoute<P>("moderation.manage", async (req, ctx, { id }) => {
  await actOnReport(ctx, id, await body(req));
  return json({ ok: true });
});
