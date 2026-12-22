import { adminRoute, json } from "@/server/http/handler";
import { query } from "@/server/services/admin/http";
import { dashboardMetrics } from "@/server/services/admin/analytics";

export const GET = adminRoute("analytics.read", async (req, ctx) => json(await dashboardMetrics(ctx, query(req))));
