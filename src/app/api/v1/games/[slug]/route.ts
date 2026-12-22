import { publicRoute, json } from "@/server/http/handler";
import { ApiError } from "@/server/http/errors";
import { enforce } from "@/server/security/rate-limit";
import { getGameBySlug } from "@/server/services/games/public";
import { PUBLIC_CACHE, routeSlug } from "@/server/services/shared/route";

export const GET = publicRoute<{ slug: string }>(async (_req, meta, params) => {
  await enforce("public.read", meta.ipHash);
  const game = await getGameBySlug(routeSlug(params));
  if (!game) throw new ApiError("not_found", "Game not found.");
  return json(game, { headers: PUBLIC_CACHE });
});
