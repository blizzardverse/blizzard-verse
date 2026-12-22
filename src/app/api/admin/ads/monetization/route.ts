import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { getMonetizationAdmin, saveMonetizationSettings } from "@/server/services/admin/ads-monetization";

export const GET = adminRoute("ads.write", async (_req, ctx) => json({ monetization: await getMonetizationAdmin(ctx) }));
export const PUT = adminRoute("ads.write", async (req, ctx) => json({ monetization: await saveMonetizationSettings(ctx, await body(req)) }));
