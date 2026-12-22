import { adminRoute, json } from "@/server/http/handler";
import { listAdPlacements } from "@/server/services/admin/ads";

export const GET = adminRoute("ads.write", async (_req, ctx) => json({ items: await listAdPlacements(ctx) }));
