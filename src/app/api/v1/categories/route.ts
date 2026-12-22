import { publicRoute, json } from "@/server/http/handler";
import { enforce } from "@/server/security/rate-limit";
import { listCategories } from "@/server/services/taxonomy/public";
import { PUBLIC_CACHE } from "@/server/services/shared/route";

export const GET = publicRoute(async (_req, meta) => {
  await enforce("public.read", meta.ipHash);
  return json({ items: await listCategories({ withCounts: true }) }, { headers: PUBLIC_CACHE });
});
