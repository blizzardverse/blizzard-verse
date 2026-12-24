import { json, publicRoute, readJson } from "@/server/http/handler";
import { enforce } from "@/server/security/rate-limit";
import { requirePlayer } from "@/server/services/players";
import { SAVE_BYTES, getSave, putSave, saveSchema } from "@/server/services/players/saves";
import { NO_STORE, routeSlug } from "@/server/services/shared/route";

export const GET = publicRoute<{ slug: string }>(async (_req, _meta, params) => {
  const { player } = await requirePlayer();
  await enforce("player.read", player._id.toHexString());
  return json({ save: await getSave(player._id, routeSlug(params)) }, { headers: NO_STORE });
});

export const PUT = publicRoute<{ slug: string }>(async (req, _meta, params) => {
  const { player } = await requirePlayer();
  await enforce("player.save", player._id.toHexString());
  return json(await putSave(player._id, routeSlug(params), await readJson(req, saveSchema, SAVE_BYTES + 1024)), { headers: NO_STORE });
});
