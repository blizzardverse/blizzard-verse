import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { createBanner, listBannersAdmin } from "@/server/services/admin/banners";

export const GET = adminRoute("content.write", async (_req, ctx) => json({ items: await listBannersAdmin(ctx) }));
export const POST = adminRoute("content.write", async (req, ctx) => json({ banner: await createBanner(ctx, await body(req)) }, { status: 201 }));
