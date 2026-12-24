import { json, publicRoute, readJson } from "@/server/http/handler";
import { enforce } from "@/server/security/rate-limit";
import { readPlayer, removePlayer, removeSchema, signUp, signUpSchema, toPlayer } from "@/server/services/players";
import { NO_STORE } from "@/server/services/shared/route";

/** Who is signed in here. */
export const GET = publicRoute(async (_req, meta) => {
  await enforce("player.read", meta.ipHash);
  const signed = await readPlayer();
  return json({ player: signed ? toPlayer(signed.player) : null }, { headers: NO_STORE });
});

/** Create an account. */
export const POST = publicRoute(async (req, meta) => json(await signUp(await readJson(req, signUpSchema, 2048), meta.ipHash), { status: 201, headers: NO_STORE }));

/** Delete the account and everything in it. */
export const DELETE = publicRoute(async (req) => {
  await removePlayer((await readJson(req, removeSchema, 2048)).password);
  return json({ ok: true }, { headers: NO_STORE });
});
