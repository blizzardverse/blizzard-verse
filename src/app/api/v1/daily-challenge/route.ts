import { publicRoute, json } from "@/server/http/handler";
import { enforce } from "@/server/security/rate-limit";
import { getDailyChallenge } from "@/server/services/games/public";
import { PUBLIC_CACHE } from "@/server/services/shared/route";

export const GET = publicRoute(async (_req, meta) => {
  await enforce("public.read", meta.ipHash);
  return json({ challenge: await getDailyChallenge() }, { headers: PUBLIC_CACHE });
});
