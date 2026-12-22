import { adminRoute, json } from "@/server/http/handler";
import { query } from "@/server/services/admin/http";
import { listAlerts } from "@/server/services/security/admin";

/** ?status=active|open|acknowledged|resolved|all&severity=&page= */
export const GET = adminRoute("security.manage", async (req, ctx) => json(await listAlerts(ctx, query(req))));
