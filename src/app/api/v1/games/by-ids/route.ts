import { z } from "zod";
import { publicRoute, readJson, json } from "@/server/http/handler";
import { enforce } from "@/server/security/rate-limit";
import { getGamesByIds } from "@/server/services/games/public";
import { objectIdSchema } from "@/server/services/shared/ids";
import { NO_STORE } from "@/server/services/shared/route";

const bodySchema = z.strictObject({ ids: z.array(objectIdSchema).max(60) });

/** Favorites / recently-played hydration (ids live in the player's localStorage). */
export const POST = publicRoute(async (req, meta) => {
  await enforce("public.read", meta.ipHash);
  const { ids } = await readJson(req, bodySchema, 8 * 1024);
  return json({ items: await getGamesByIds(ids) }, { headers: NO_STORE });
});
