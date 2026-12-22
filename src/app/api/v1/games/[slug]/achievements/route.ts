import { publicRoute, readJson, json } from "@/server/http/handler";
import { anonIdentity } from "@/server/security/anon";
import { enforce } from "@/server/security/rate-limit";
import { achievementBodySchema, recordAchievement } from "@/server/services/achievements";
import { NO_STORE, routeSlug } from "@/server/services/shared/route";

export const POST = publicRoute<{ slug: string }>(async (req, _meta, params) => {
  const slug = routeSlug(params);
  const { anonIdHash } = await anonIdentity();
  await enforce("public.achievement", anonIdHash);
  const body = await readJson(req, achievementBodySchema, 1024);
  return json(await recordAchievement(slug, anonIdHash, body.id), { headers: NO_STORE });
});
