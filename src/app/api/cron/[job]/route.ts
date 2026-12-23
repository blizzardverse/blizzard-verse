import { publicRoute, json } from "@/server/http/handler";
import { ApiError } from "@/server/http/errors";
import { refreshPublicSite } from "@/server/http/refresh";
import { env } from "@/config/env";
import { logger } from "@/server/logger";
import { audit } from "@/server/security/audit";
import { safeEqual } from "@/server/security/crypto";
import { isJobName, runJob } from "@/server/services/jobs";

export const maxDuration = 300;

/** Vercel Cron / external scheduler: GET with `Authorization: Bearer $CRON_SECRET` (constant-time compare). */
export const GET = publicRoute<{ job: string }>(async (req, _meta, params) => {
  const header = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${env().CRON_SECRET}`;
  if (!safeEqual(header, expected)) throw new ApiError("unauthorized", "Unauthorized.");
  if (!isJobName(params.job)) throw new ApiError("not_found", "Unknown job.");
  const started = Date.now();
  const result = await runJob(params.job);
  refreshPublicSite();
  const ms = Date.now() - started;
  logger.info("cron_job_done", { job: params.job, ms });
  await audit({ action: "job.run", targetType: "job", targetId: params.job, meta: { ms } });
  return json({ job: params.job, ms, result }, { headers: { "Cache-Control": "no-store" } });
});
