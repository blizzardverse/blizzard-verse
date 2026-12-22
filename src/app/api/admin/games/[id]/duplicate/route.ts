import { adminRoute, json } from "@/server/http/handler";
import { duplicateGame } from "@/server/services/admin/games";

type P = { id: string };
export const POST = adminRoute<P>("games.read", async (_req, ctx, { id }) => json({ game: await duplicateGame(ctx, id) }, { status: 201 }));
