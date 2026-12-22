import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { setEntityNoindex } from "@/server/services/admin/seo";

/** { type: game|category|collection|page, id, noindex } */
export const POST = adminRoute("content.write", async (req, ctx) => {
  await setEntityNoindex(ctx, await body(req));
  return json({ ok: true });
});
