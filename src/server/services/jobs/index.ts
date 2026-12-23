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

const BY_NAME: ReadonlyMap<string, () => Promise<unknown>> = new Map(Object.entries(JOBS));

export function isJobName(v: string): v is JobName {
  return BY_NAME.has(v);
}

export async function runJob(name: JobName): Promise<unknown> {
  const job = BY_NAME.get(name);
  if (!job) throw new Error("Unknown job");
  return job();
}
