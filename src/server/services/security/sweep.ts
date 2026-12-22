import "server-only";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { logger } from "@/server/logger";
import type { SecuritySeverity } from "@/server/models/types";
import { alertsCol } from "@/server/security/detection/alerts";
import { detectionEnv } from "@/server/security/detection/config";

/** Open/acknowledged alerts with no new activity for this long are auto-resolved. */
export const STALE_ALERT_DAYS = 7;
/** Resolved alerts are deleted after this long. */
export const RESOLVED_ALERT_RETENTION_DAYS = 180;
const DAY = 86400_000;

export interface SecuritySweepResult {
  staleAlertsResolved: number;
  eventsPruned: number;
  alertsPruned: number;
  expiredBlocksRemoved: number;
  yesterday: { day: string; total: number; bySeverity: Record<SecuritySeverity, number>; topTypes: { type: string; count: number }[] };
}

/**
 * Daily security maintenance (cron `security-sweep`):
 *  - auto-resolve stale alerts (kept for the record, marked in actionsTaken)
 *  - prune events beyond SECURITY_EVENT_RETENTION_DAYS (the TTL index is fixed at 90 days)
 *  - prune long-resolved alerts and expired blocks (TTL lag)
 *  - summarize yesterday's event counts (returned + logged)
 */
export async function securitySweep(now: Date = new Date()): Promise<SecuritySweepResult> {
  const retentionDays = detectionEnv().SECURITY_EVENT_RETENTION_DAYS;
  const alerts = await alertsCol();
  const events = await cols.securityEvents();

  const stale = await alerts.updateMany(
    { status: { $in: ["open", "acknowledged"] }, lastSeenAt: { $lt: new Date(now.getTime() - STALE_ALERT_DAYS * DAY) } },
    { $set: { status: "resolved", resolvedBy: null, resolvedAt: now }, $push: { actionsTaken: { $each: ["auto_resolved:stale"], $slice: -50 } } },
  );
  const eventsPruned = (await events.deleteMany({ createdAt: { $lt: new Date(now.getTime() - retentionDays * DAY) } })).deletedCount;
  const alertsPruned = (await alerts.deleteMany({ status: "resolved", lastSeenAt: { $lt: new Date(now.getTime() - RESOLVED_ALERT_RETENTION_DAYS * DAY) } })).deletedCount;
  const expiredBlocksRemoved = (await (await cols.ipBlocks()).deleteMany({ expiresAt: { $lte: now } })).deletedCount;

  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - DAY);
  const dayEnd = new Date(dayStart.getTime() + DAY);
  const rows = await events
    .aggregate<{ _id: { type: string; severity: SecuritySeverity }; n: number }>(
      [{ $match: { createdAt: { $gte: dayStart, $lt: dayEnd } } }, { $group: { _id: { type: "$type", severity: "$severity" }, n: { $sum: 1 } } }, { $limit: 500 }],
      { maxTimeMS: queryTimeout() * 4 },
    )
    .toArray();
  const bySeverity: Record<SecuritySeverity, number> = { info: 0, low: 0, medium: 0, high: 0, critical: 0 };
  const byType = new Map<string, number>();
  let total = 0;
  for (const r of rows) {
    total += r.n;
    if (r._id.severity in bySeverity) bySeverity[r._id.severity] += r.n;
    byType.set(r._id.type, (byType.get(r._id.type) ?? 0) + r.n);
  }
  const topTypes = [...byType.entries()].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count).slice(0, 10);
  const result: SecuritySweepResult = {
    staleAlertsResolved: stale.modifiedCount,
    eventsPruned,
    alertsPruned,
    expiredBlocksRemoved,
    yesterday: { day: dayStart.toISOString().slice(0, 10), total, bySeverity, topTypes },
  };
  logger.info("security_daily_summary", { day: result.yesterday.day, total, ...bySeverity, staleAlertsResolved: result.staleAlertsResolved, eventsPruned });
  return result;
}
