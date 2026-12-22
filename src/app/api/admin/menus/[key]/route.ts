import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { saveMenu } from "@/server/services/admin/menus";

export const PUT = adminRoute<{ key: string }>("content.write", async (req, ctx, { key }) => json({ menu: await saveMenu(ctx, key, await body(req)) }));
