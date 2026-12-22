import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { deletePage, updatePage } from "@/server/services/admin/pages";

type P = { id: string };
export const PUT = adminRoute<P>("content.write", async (req, ctx, { id }) => json({ page: await updatePage(ctx, id, await body(req, 256 * 1024)) }));
export const DELETE = adminRoute<P>("content.write", async (_req, ctx, { id }) => {
  await deletePage(ctx, id);
  return json({ ok: true });
});
