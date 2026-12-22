import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { createPage, listPagesAdmin } from "@/server/services/admin/pages";

export const GET = adminRoute("content.write", async (_req, ctx) => json({ items: await listPagesAdmin(ctx) }));
export const POST = adminRoute("content.write", async (req, ctx) => json({ page: await createPage(ctx, await body(req, 256 * 1024)) }, { status: 201 }));
