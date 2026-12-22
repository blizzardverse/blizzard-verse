import { publicRoute, json } from "@/server/http/handler";
import { anonIdentity } from "@/server/security/anon";
import { enforce } from "@/server/security/rate-limit";
import { createScoreSession } from "@/server/services/scores/submit";
import { NO_STORE, routeSlug } from "@/server/services/shared/route";

export const POST = publicRoute<{ slug: string }>(async (_req, meta, params) => {
  const slug = routeSlug(params);
  const { anonIdHash } = await anonIdentity();
  await enforce("public.score.session", anonIdHash);
  await enforce("public.score.session", meta.ipHash);
  return json(await createScoreSession(slug, anonIdHash), { headers: NO_STORE });
});
