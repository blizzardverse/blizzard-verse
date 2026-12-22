import { z } from "zod";
import { publicRoute, parseQuery, json } from "@/server/http/handler";
import { ApiError } from "@/server/http/errors";
import { enforce } from "@/server/security/rate-limit";
import { findPublishedGameDoc } from "@/server/services/games/public";
import { getLeaderboard } from "@/server/services/scores/public";
import { getSiteSettings } from "@/server/services/settings";
import { boolFlag, PUBLIC_CACHE, routeSlug } from "@/server/services/shared/route";

const querySchema = z.strictObject({ verified: boolFlag, limit: z.coerce.number().int().min(1).max(100).optional() });

export const GET = publicRoute<{ slug: string }>(async (req, meta, params) => {
  await enforce("public.read", meta.ipHash);
  const q = parseQuery(req, querySchema);
  const game = await findPublishedGameDoc(routeSlug(params));
  if (!game) throw new ApiError("not_found", "Game not found.");
  const enabled = (await getSiteSettings()).leaderboards.enabled;
  const items = enabled ? await getLeaderboard(game._id.toHexString(), { verifiedOnly: q.verified, limit: q.limit }) : [];
  return json({ enabled, verifiedOnly: q.verified, items }, { headers: PUBLIC_CACHE });
});
