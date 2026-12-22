import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { checkGameUrl } from "@/server/services/admin/games";

type P = { id: string };
export const POST = adminRoute<P>("games.read", async (req, ctx) => json(await checkGameUrl(ctx, await body(req))));
