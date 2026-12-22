import { adminRoute, json } from "@/server/http/handler";
import { listMenusAdmin } from "@/server/services/admin/menus";

export const GET = adminRoute("content.write", async (_req, ctx) => json({ items: await listMenusAdmin(ctx) }));
