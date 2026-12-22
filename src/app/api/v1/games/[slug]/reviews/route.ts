import { z } from "zod";
import { publicRoute, parseQuery, readJson, json } from "@/server/http/handler";
import { ApiError } from "@/server/http/errors";
import { anonIdentity } from "@/server/security/anon";
import { enforce } from "@/server/security/rate-limit";
import { findPublishedGameDoc } from "@/server/services/games/public";
import { listVisibleReviews } from "@/server/services/reviews/public";
import { reviewBodySchema, submitReview } from "@/server/services/reviews/submit";
import { NO_STORE, PUBLIC_CACHE, routeSlug } from "@/server/services/shared/route";

const querySchema = z.strictObject({ limit: z.coerce.number().int().min(1).max(50).optional() });

export const GET = publicRoute<{ slug: string }>(async (req, meta, params) => {
  await enforce("public.read", meta.ipHash);
  const { limit } = parseQuery(req, querySchema);
  const game = await findPublishedGameDoc(routeSlug(params));
  if (!game) throw new ApiError("not_found", "Game not found.");
  return json({ items: await listVisibleReviews(game._id.toHexString(), limit) }, { headers: PUBLIC_CACHE });
});

export const POST = publicRoute<{ slug: string }>(async (req, meta, params) => {
  const slug = routeSlug(params);
  const { anonIdHash } = await anonIdentity();
  await enforce("public.rating", meta.ipHash);
  await enforce("public.rating", anonIdHash);
  const body = await readJson(req, reviewBodySchema, 8 * 1024);
  const res = await submitReview({ slug, anonIdHash, ipHash: meta.ipHash, body });
  return json(res, { status: 200, headers: NO_STORE });
});
