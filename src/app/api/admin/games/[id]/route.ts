import { adminRoute, json } from "@/server/http/handler";
import { ApiError } from "@/server/http/errors";
import { body, optionalBody } from "@/server/services/admin/http";
import { deleteGame, getGameForEdit, updateGame } from "@/server/services/admin/games";

type P = { id: string };
export const GET = adminRoute<P>("games.read", async (_req, ctx, { id }) => {
  const game = await getGameForEdit(ctx, id);
  if (!game) throw new ApiError("not_found", "Game not found.");
  return json({ game });
});
export const PUT = adminRoute<P>("games.read", async (req, ctx, { id }) => json({ game: await updateGame(ctx, id, await body(req)) }));
export const DELETE = adminRoute<P>("games.delete", async (req, ctx, { id }) => {
  await deleteGame(ctx, id, await optionalBody(req));
  return json({ ok: true });
});
