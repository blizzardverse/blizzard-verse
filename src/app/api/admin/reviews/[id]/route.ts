import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { deleteReview, moderateReview } from "@/server/services/admin/moderation";

type P = { id: string };
/** { status: visible | hidden } */
export const PATCH = adminRoute<P>("moderation.manage", async (req, ctx, { id }) => {
  await moderateReview(ctx, id, await body(req));
  return json({ ok: true });
});
export const DELETE = adminRoute<P>("moderation.manage", async (_req, ctx, { id }) => {
  await deleteReview(ctx, id);
  return json({ ok: true });
});
