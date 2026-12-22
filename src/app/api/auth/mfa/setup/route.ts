import { adminRoute, json } from "@/server/http/handler";
import { setupMfa } from "@/server/services/auth";

export const POST = adminRoute(null, async (_req, ctx) => json(await setupMfa(ctx, ctx.meta)));
