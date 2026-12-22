/** Edit rights are ownership-aware (games.write, or games.write_own on own games): checked in the services via canEditGame. */
import { adminRoute, json } from "@/server/http/handler";
import { body, query } from "@/server/services/admin/http";
import { createGame, listGamesAdmin } from "@/server/services/admin/games";

export const GET = adminRoute("games.read", async (req, ctx) => json(await listGamesAdmin(ctx, query(req))));
export const POST = adminRoute("games.read", async (req, ctx) => json({ game: await createGame(ctx, await body(req)) }, { status: 201 }));
