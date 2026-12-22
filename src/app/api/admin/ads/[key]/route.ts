import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { saveAdPlacement } from "@/server/services/admin/ads";

export const PUT = adminRoute<{ key: string }>("ads.write", async (req, ctx, { key }) => json({ placement: await saveAdPlacement(ctx, key, await body(req)) }));
