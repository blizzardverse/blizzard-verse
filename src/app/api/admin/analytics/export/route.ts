import { adminRoute } from "@/server/http/handler";
import { query } from "@/server/services/admin/http";
import { analyticsCsv } from "@/server/services/admin/analytics";
import { auditAdmin } from "@/server/services/admin/context";

/** CSV download of daily rollups for the range/filters. */
export const GET = adminRoute("analytics.read", async (req, ctx) => {
  const q = query(req);
  const { filename, body } = await analyticsCsv(ctx, q);
  await auditAdmin(ctx, "analytics.export", { type: "analytics", id: null }, { from: q.from ?? null, to: q.to ?? null, event: q.event ?? null, gameId: q.gameId ?? null });
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
});
