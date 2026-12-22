import { publicRoute, readJson, json } from "@/server/http/handler";
import { anonIdentity } from "@/server/security/anon";
import { enforce } from "@/server/security/rate-limit";
import { scoreBodySchema, submitScore } from "@/server/services/scores/submit";
import { NO_STORE, routeSlug } from "@/server/services/shared/route";

export const POST = publicRoute<{ slug: string }>(async (req, meta, params) => {
  const slug = routeSlug(params);
  const { anonIdHash } = await anonIdentity();
  await enforce("public.score.submit", anonIdHash);
  await enforce("public.score.submit", meta.ipHash);
  const body = await readJson(req, scoreBodySchema, 64 * 1024);
  return json(await submitScore({ slug, anonIdHash, body, ipHash: meta.ipHash }), { headers: NO_STORE });
});
