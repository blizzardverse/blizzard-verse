import { adminRoute, json } from "@/server/http/handler";
import { query } from "@/server/services/admin/http";
import { slugAvailable } from "@/server/services/admin/games";

export const GET = adminRoute(null, async (req, ctx) => json(await slugAvailable(ctx, query(req))));
