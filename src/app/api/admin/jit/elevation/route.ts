import { adminRoute, json } from "@/server/http/handler";
import { dropElevation } from "@/server/services/admin/jit";

/** Drop privileges: ends this session's active elevation (and cancels a pending request). */
export const DELETE = adminRoute(null, async (_req, ctx) => json(await dropElevation(ctx)));
