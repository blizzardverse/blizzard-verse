import { publicRoute, readJson, json } from "@/server/http/handler";
import { anonIdentity } from "@/server/security/anon";
import { enforce } from "@/server/security/rate-limit";
import { reportBodySchema, submitReport } from "@/server/services/reports/submit";
import { NO_STORE, routeSlug } from "@/server/services/shared/route";

export const POST = publicRoute<{ slug: string }>(async (req, meta, params) => {
  const slug = routeSlug(params);
  const { anonIdHash } = await anonIdentity();
  await enforce("public.report", meta.ipHash);
  await enforce("public.report", anonIdHash);
  const body = await readJson(req, reportBodySchema, 8 * 1024);
  return json(await submitReport({ slug, anonIdHash, ipHash: meta.ipHash, body }), { headers: NO_STORE });
});
