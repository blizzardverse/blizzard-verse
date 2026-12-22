import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { changeGameStatus } from "@/server/services/admin/games";

type P = { id: string };
export const POST = adminRoute<P>("games.publish", async (req, ctx, { id }) => json({ game: await changeGameStatus(ctx, id, await body(req)) }));
