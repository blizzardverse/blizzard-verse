import { json, publicRoute } from "@/server/http/handler";
import { enforce } from "@/server/security/rate-limit";
import { requirePlayer } from "@/server/services/players";
import { listSaves } from "@/server/services/players/saves";
import { NO_STORE } from "@/server/services/shared/route";

/** Every saved game of the signed-in player. */
export const GET = publicRoute(async () => {
  const { player } = await requirePlayer();
  await enforce("player.read", player._id.toHexString());
  return json({ items: await listSaves(player._id) }, { headers: NO_STORE });
});
