import { json, publicRoute, readJson } from "@/server/http/handler";
import { clearPlayerCookie, closeSession, readPlayer, signIn, signInSchema } from "@/server/services/players";
import { NO_STORE } from "@/server/services/shared/route";

export const POST = publicRoute(async (req, meta) => json({ player: await signIn(await readJson(req, signInSchema, 2048), meta.ipHash) }, { headers: NO_STORE }));

export const DELETE = publicRoute(async () => {
  const signed = await readPlayer();
  if (signed) await closeSession(signed.session._id);
  await clearPlayerCookie();
  return json({ ok: true }, { headers: NO_STORE });
});
