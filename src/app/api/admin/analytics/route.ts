import { adminRoute, json } from "@/server/http/handler";
import { query } from "@/server/services/admin/http";
import { analyticsReport } from "@/server/services/admin/analytics";

/** ?from=YYYY-MM-DD&to=YYYY-MM-DD&gameId=&event= */
export const GET = adminRoute("analytics.read", async (req, ctx) => json(await analyticsReport(ctx, query(req))));
