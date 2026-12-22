import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { deleteCollection, updateCollection } from "@/server/services/admin/collections";

type P = { id: string };
export const PUT = adminRoute<P>("taxonomy.write", async (req, ctx, { id }) => json({ collection: await updateCollection(ctx, id, await body(req)) }));
export const DELETE = adminRoute<P>("taxonomy.write", async (_req, ctx, { id }) => {
  await deleteCollection(ctx, id);
  return json({ ok: true });
});
