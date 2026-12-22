import { z } from "zod";
import { publicRoute, parseQuery, json } from "@/server/http/handler";
import { enforce } from "@/server/security/rate-limit";
import { GAME_FILTERS, GAME_SORTS, listGames, MAX_PAGE_SIZE, MAX_QUERY_LENGTH } from "@/server/services/games/public";
import { slugSchema } from "@/server/services/shared/ids";
import { PUBLIC_CACHE } from "@/server/services/shared/route";

const querySchema = z.strictObject({
  q: z.string().trim().max(MAX_QUERY_LENGTH).optional(),
  category: slugSchema.optional(),
  tag: slugSchema.optional(),
  sort: z.enum(GAME_SORTS).optional(),
  filter: z.enum(GAME_FILTERS).optional(),
  device: z.enum(["desktop", "mobile", "tablet"]).optional(),
  page: z.coerce.number().int().min(1).max(500).optional(),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
});

export const GET = publicRoute(async (req, meta) => {
  await enforce("public.search", meta.ipHash);
  const q = parseQuery(req, querySchema);
  return json(await listGames(q), { headers: PUBLIC_CACHE });
});
