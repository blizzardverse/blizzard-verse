import { adminRoute, json } from "@/server/http/handler";
import { query } from "@/server/services/admin/http";
import { listAuditLogs } from "@/server/services/admin/audit-logs";

/** ?action=prefix&actor=email&targetType=&targetId=&from=&to=&page= */
export const GET = adminRoute("audit.read", async (req, ctx) => json(await listAuditLogs(ctx, query(req))));
