import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { moveCategory } from "@/server/services/admin/categories";

type P = { id: string };
export const POST = adminRoute<P>("taxonomy.write", async (req, ctx, { id }) => {
  await moveCategory(ctx, id, await body(req));
  return json({ ok: true });
});
