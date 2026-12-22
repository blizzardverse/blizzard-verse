import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { deleteMedia, mediaUsage, updateMediaAlt } from "@/server/services/admin/media";

type P = { id: string };
/** Where the image is used. */
export const GET = adminRoute<P>(null, async (_req, ctx, { id }) => json({ usage: await mediaUsage(ctx, id) }));
export const PATCH = adminRoute<P>("content.write", async (req, ctx, { id }) => json({ media: await updateMediaAlt(ctx, id, await body(req)) }));
export const DELETE = adminRoute<P>("content.write", async (_req, ctx, { id }) => {
  await deleteMedia(ctx, id);
  return json({ ok: true });
});
