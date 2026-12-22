import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { moveCollection } from "@/server/services/admin/collections";

type P = { id: string };
export const POST = adminRoute<P>("taxonomy.write", async (req, ctx, { id }) => {
  await moveCollection(ctx, id, await body(req));
  return json({ ok: true });
});
