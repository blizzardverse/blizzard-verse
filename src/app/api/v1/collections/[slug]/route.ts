import { publicRoute, json } from "@/server/http/handler";
import { ApiError } from "@/server/http/errors";
import { enforce } from "@/server/security/rate-limit";
import { getCollectionBySlug } from "@/server/services/taxonomy/public";
import { PUBLIC_CACHE, routeSlug } from "@/server/services/shared/route";

export const GET = publicRoute<{ slug: string }>(async (_req, meta, params) => {
  await enforce("public.read", meta.ipHash);
  const col = await getCollectionBySlug(routeSlug(params));
  if (!col) throw new ApiError("not_found", "Collection not found.");
  return json(col, { headers: PUBLIC_CACHE });
});
