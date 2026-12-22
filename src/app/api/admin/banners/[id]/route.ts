import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { deleteBanner, updateBanner } from "@/server/services/admin/banners";

type P = { id: string };
export const PUT = adminRoute<P>("content.write", async (req, ctx, { id }) => json({ banner: await updateBanner(ctx, id, await body(req)) }));
export const DELETE = adminRoute<P>("content.write", async (_req, ctx, { id }) => {
  await deleteBanner(ctx, id);
  return json({ ok: true });
});
