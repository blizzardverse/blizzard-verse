import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { createCategory, listCategoriesAdmin } from "@/server/services/admin/categories";

export const GET = adminRoute("taxonomy.write", async (_req, ctx) => json({ items: await listCategoriesAdmin(ctx) }));
export const POST = adminRoute("taxonomy.write", async (req, ctx) => json({ category: await createCategory(ctx, await body(req)) }, { status: 201 }));
