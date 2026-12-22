import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { actOnLeaderboardEntry } from "@/server/services/admin/moderation";

type P = { id: string };
/** { action: approve | reject } */
export const PATCH = adminRoute<P>("moderation.manage", async (req, ctx, { id }) => {
  await actOnLeaderboardEntry(ctx, id, await body(req));
  return json({ ok: true });
});
