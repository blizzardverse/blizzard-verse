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
  /** Everything, once a day. One schedule is all a Vercel Hobby project needs; a failing step does not stop the others. */
  daily: async () => {
    const out: Record<string, unknown> = {};
    for (const [name, step] of Object.entries({ publishGames: publishScheduled, publishHomepage: publishScheduledHomepage, analytics: rollupAnalytics, storage: cleanupStorage, history: pruneHistory, security: securitySweep })) {
      try { out[name] = await step(); } catch (err) { out[name] = { failed: err instanceof Error ? err.message.slice(0, 200) : "unknown" }; }
    }
    return out;
  },
} as const;

export type JobName = keyof typeof JOBS;
export const JOB_NAMES = Object.keys(JOBS) as JobName[];

export function isJobName(v: string): v is JobName {
  return Object.prototype.hasOwnProperty.call(JOBS, v);
}

export async function runJob(name: JobName): Promise<unknown> {
  return JOBS[name]();
}
