import { z } from "zod";
import { publicRoute, parseQuery, json } from "@/server/http/handler";
import { enforce } from "@/server/security/rate-limit";
import { searchSuggestions } from "@/server/services/games/public";
import { PUBLIC_CACHE } from "@/server/services/shared/route";

const querySchema = z.strictObject({ q: z.string().trim().min(1).max(60) });

export const GET = publicRoute(async (req, meta) => {
  await enforce("public.search", meta.ipHash);
  const { q } = parseQuery(req, querySchema);
  return json(await searchSuggestions(q), { headers: PUBLIC_CACHE });
});
