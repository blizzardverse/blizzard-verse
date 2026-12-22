import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { saveSeoDefaults, seoOverview } from "@/server/services/admin/seo";

export const GET = adminRoute("content.write", async (_req, ctx) => json(await seoOverview(ctx)));
export const PUT = adminRoute("content.write", async (req, ctx) => json({ defaults: await saveSeoDefaults(ctx, await body(req)) }));
