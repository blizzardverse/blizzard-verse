import { adminRoute, json } from "@/server/http/handler";
import { query } from "@/server/services/admin/http";
import { listEvents } from "@/server/services/security/admin";

/** ?type=&severity=(minimum)&window=1h|24h|7d|30d&ipHash=&page= */
export const GET = adminRoute("security.manage", async (req, ctx) => json(await listEvents(ctx, query(req))));
