import { adminRoute, json } from "@/server/http/handler";
import { query } from "@/server/services/admin/http";
import { searchGameRefs } from "@/server/services/admin/lookup";

export const GET = adminRoute(null, async (req, ctx) => json({ items: await searchGameRefs(ctx, query(req).q ?? "") }));
