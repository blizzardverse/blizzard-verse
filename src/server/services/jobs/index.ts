import "server-only";
import { rollupAnalytics } from "./analytics";
import { cleanupStorage } from "./cleanup";
import { pruneHistory } from "./prune";
import { publishScheduled, publishScheduledHomepage } from "./publish";
import { securitySweep } from "@/server/services/security/sweep";

export { publishScheduled, publishScheduledHomepage, rollupAnalytics, cleanupStorage, pruneHistory, securitySweep };

export const JOBS = {
  "publish-scheduled": () => publishScheduled(),
  "publish-homepage": () => publishScheduledHomepage(),
  "rollup-analytics": () => rollupAnalytics(),
  "cleanup-storage": () => cleanupStorage(),
  "prune-history": () => pruneHistory(),
  /** Security maintenance: stale alerts, event retention, daily summary (stream B). */
  "security-sweep": () => securitySweep(),
  /** Frequent cron: both publishers in one call. */
  "publish-all": async () => ({ games: await publishScheduled(), homepage: await publishScheduledHomepage() }),
} as const;

export type JobName = keyof typeof JOBS;
export const JOB_NAMES = Object.keys(JOBS) as JobName[];

export function isJobName(v: string): v is JobName {
  return Object.prototype.hasOwnProperty.call(JOBS, v);
}

export async function runJob(name: JobName): Promise<unknown> {
  return JOBS[name]();
}
