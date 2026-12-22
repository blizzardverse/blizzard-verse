import { adminRoute, json } from "@/server/http/handler";
import { query } from "@/server/services/admin/http";
import { listLeaderboardAdmin } from "@/server/services/admin/moderation";

export const GET = adminRoute("moderation.manage", async (req, ctx) => json(await listLeaderboardAdmin(ctx, query(req))));
