import { publicRoute, readJson, json } from "@/server/http/handler";
import { anonIdentity } from "@/server/security/anon";
import { enforce } from "@/server/security/rate-limit";
import { eventsBodySchema, ingestEvents } from "@/server/services/analytics/ingest";
import { NO_STORE } from "@/server/services/shared/route";

export const POST = publicRoute(async (req, meta) => {
  await enforce("public.track", meta.ipHash);
  const body = await readJson(req, eventsBodySchema, 32 * 1024);
  if (body.consent === false) return json({ accepted: 0, duplicates: 0, ignored: body.events.length }, { status: 202, headers: NO_STORE });
  const { anonIdHash } = await anonIdentity();
  await enforce("public.track", anonIdHash);
  return json(await ingestEvents(body, anonIdHash), { status: 202, headers: NO_STORE });
});
