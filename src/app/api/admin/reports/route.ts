import { adminRoute, json } from "@/server/http/handler";
import { query } from "@/server/services/admin/http";
import { listReportsAdmin } from "@/server/services/admin/moderation";

export const GET = adminRoute("moderation.manage", async (req, ctx) => json(await listReportsAdmin(ctx, query(req))));
