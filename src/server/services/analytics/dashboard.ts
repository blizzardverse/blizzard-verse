import "server-only";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { env } from "@/config/env";
import { logger } from "@/server/logger";
import { ANALYTICS_EVENTS, type AnalyticsEventName, type GameStatus } from "@/server/models/types";
import { storage } from "@/server/storage";
import { hex, iso, utcDay } from "@/server/services/shared/mappers";

export interface DashboardMetrics {
  range: { from: string; to: string; days: number };
  /** Human-readable definitions of every metric below, for display in the admin UI. */
  definitions: Record<"launches" | "uniqueVisitors" | "sessions" | "avgSessionDurationMs" | "topGames" | "topCategories" | "daily" | "searchTopTerms" | "storage", string>;
  games: Record<GameStatus, number> & { total: number };
  launches: number;
  uniqueVisitors: number;
  sessions: { count: number; avgDurationMs: number | null };
  topGames: { id: string; slug: string; title: string; launches: number }[];
  topCategories: { id: string; slug: string; name: string; launches: number; views: number }[];
  daily: { day: string; counts: Record<AnalyticsEventName, number> }[];
  recentAudit: { id: string; action: string; actorEmail: string | null; targetType: string | null; targetId: string | null; createdAt: string }[];
  storage: { objects: number; bytes: number } | null;
  searchTopTerms: { term: string; count: number }[];
  rawRetentionDays: number;
}

const MAX_RANGE_DAYS = 366;

function emptyCounts(): Record<AnalyticsEventName, number> {
  return Object.fromEntries(ANALYTICS_EVENTS.map((n) => [n, 0])) as Record<AnalyticsEventName, number>;
}

function dayList(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end && out.length <= MAX_RANGE_DAYS) {
    out.push(utcDay(d));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export async function getDashboardMetrics(range: { from: Date; to: Date }): Promise<DashboardMetrics> {
  let from = range.from;
  let to = range.to;
  if (!(from instanceof Date) || Number.isNaN(from.getTime())) from = new Date(Date.now() - 29 * 86400_000);
  if (!(to instanceof Date) || Number.isNaN(to.getTime())) to = new Date();
  if (from > to) [from, to] = [to, from];
  if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86400_000) from = new Date(to.getTime() - MAX_RANGE_DAYS * 86400_000);
  const fromDay = utcDay(from);
  const toDay = utcDay(to);
  const dayMatch = { day: { $gte: fromDay, $lte: toDay } };
  const t = { maxTimeMS: queryTimeout() };

  const [statusRows, dailyRows, visitorRow, topGameRows, topCatRows, auditRows, searchRows, storageStats] = await Promise.all([
    cols.games().then((c) => c.aggregate<{ _id: GameStatus; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }], t).toArray()),
    cols.analyticsDaily().then((c) =>
      c.aggregate<{ _id: { day: string; name: AnalyticsEventName }; count: number; dur: number }>(
        [{ $match: dayMatch }, { $group: { _id: { day: "$day", name: "$name" }, count: { $sum: "$count" }, dur: { $sum: { $ifNull: ["$totalDurationMs", 0] } } } }, { $limit: 20000 }],
        t,
      ).toArray(),
    ),
    cols.analyticsVisitors().then((c) =>
      c.aggregate<{ n: number }>([{ $match: dayMatch }, { $group: { _id: "$anonIdHash" } }, { $count: "n" }], { ...t, allowDiskUse: true }).next(),
    ),
    cols.analyticsDaily().then((c) =>
      c.aggregate<{ _id: import("mongodb").ObjectId; launches: number; slug?: string; title?: string }>(
        [
          { $match: { ...dayMatch, name: "game_launch", gameId: { $ne: null } } },
          { $group: { _id: "$gameId", launches: { $sum: "$count" } } },
          { $sort: { launches: -1 } },
          { $limit: 10 },
          { $lookup: { from: "games", localField: "_id", foreignField: "_id", as: "g", pipeline: [{ $project: { slug: 1, title: 1 } }] } },
          { $project: { launches: 1, slug: { $first: "$g.slug" }, title: { $first: "$g.title" } } },
        ],
        t,
      ).toArray(),
    ),
    cols.analyticsDaily().then((c) =>
      c.aggregate<{ _id: import("mongodb").ObjectId; launches: number; views: number; slug?: string; name?: string }>(
        [
          { $match: { ...dayMatch, name: { $in: ["game_launch", "category_view"] }, categoryId: { $ne: null } } },
          {
            $group: {
              _id: "$categoryId",
              launches: { $sum: { $cond: [{ $eq: ["$name", "game_launch"] }, "$count", 0] } },
              views: { $sum: { $cond: [{ $eq: ["$name", "category_view"] }, "$count", 0] } },
            },
          },
          { $sort: { launches: -1, views: -1 } },
          { $limit: 10 },
          { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "c", pipeline: [{ $project: { slug: 1, name: 1 } }] } },
          { $project: { launches: 1, views: 1, slug: { $first: "$c.slug" }, name: { $first: "$c.name" } } },
        ],
        t,
      ).toArray(),
    ),
    cols.auditLogs().then((c) => c.find({}, { sort: { createdAt: -1 }, projection: { action: 1, actorEmail: 1, targetType: 1, targetId: 1, createdAt: 1 }, ...t }).limit(15).toArray()),
    cols.analyticsEvents().then((c) =>
      c.aggregate<{ _id: string; n: number }>(
        [
          { $match: { name: "search_performed", createdAt: { $gte: from, $lte: to }, "props.query": { $type: "string", $ne: "" } } },
          { $group: { _id: "$props.query", n: { $sum: 1 } } },
          { $sort: { n: -1 } },
          { $limit: 15 },
        ],
        t,
      ).toArray(),
    ),
    storage()
      .stats()
      .catch((err: unknown) => {
        logger.warn("storage_stats_failed", { error: err instanceof Error ? err.message : "unknown" });
        return null;
      }),
  ]);

  const games: DashboardMetrics["games"] = { draft: 0, published: 0, unpublished: 0, scheduled: 0, archived: 0, total: 0 };
  for (const r of statusRows) {
    if (r._id in games) games[r._id] = r.n;
    games.total += r.n;
  }

  const byDay = new Map<string, Record<AnalyticsEventName, number>>(dayList(fromDay, toDay).map((d) => [d, emptyCounts()]));
  let launches = 0;
  let sessionEnds = 0;
  let durationSum = 0;
  for (const r of dailyRows) {
    const counts = byDay.get(r._id.day);
    if (counts) counts[r._id.name] = (counts[r._id.name] ?? 0) + r.count;
    if (r._id.name === "game_launch") launches += r.count;
    if (r._id.name === "game_session_end") {
      sessionEnds += r.count;
      durationSum += r.dur;
    }
  }

  return {
    range: { from: from.toISOString(), to: to.toISOString(), days: byDay.size },
    definitions: {
      launches: "Number of game_launch events (each time a player starts a game in the player page). Not deduplicated; game stats.plays counts at most one launch per player per game per 30 minutes.",
      uniqueVisitors: "Distinct anonymous player ids (random first-party cookie, stored only as a salted hash) that sent at least one analytics event in the range, with consent where required. Different browsers/devices count separately.",
      sessions: "Number of game_session_end events (a play session that ended or was left).",
      avgSessionDurationMs: "Total reported session duration divided by session count. Each session is capped at 4 hours to ignore idle tabs.",
      topGames: "Games ranked by game_launch events in the range.",
      topCategories: "Categories ranked by launches of their games, with category page views (category_view).",
      daily: "Per-day (UTC) totals of each analytics event, from the long-term daily rollups.",
      searchTopTerms: `Most frequent search queries (search_performed), from raw events which are kept ${env().ANALYTICS_RETENTION_DAYS} days.`,
      storage: "Objects and bytes in object storage (local driver only; null when the provider can't report it cheaply).",
    },
    games,
    launches,
    uniqueVisitors: visitorRow?.n ?? 0,
    sessions: { count: sessionEnds, avgDurationMs: sessionEnds > 0 ? Math.round(durationSum / sessionEnds) : null },
    topGames: topGameRows.map((r) => ({ id: hex(r._id), slug: r.slug ?? "", title: r.title ?? "(deleted game)", launches: r.launches })),
    topCategories: topCatRows.map((r) => ({ id: hex(r._id), slug: r.slug ?? "", name: r.name ?? "(deleted category)", launches: r.launches, views: r.views })),
    daily: [...byDay.entries()].map(([day, counts]) => ({ day, counts })),
    recentAudit: auditRows.map((a) => ({
      id: hex(a._id),
      action: a.action,
      actorEmail: a.actorEmail ?? null,
      targetType: a.targetType ?? null,
      targetId: a.targetId ?? null,
      createdAt: iso(a.createdAt) ?? "",
    })),
    storage: storageStats,
    searchTopTerms: searchRows.map((r) => ({ term: r._id, count: r.n })),
    rawRetentionDays: env().ANALYTICS_RETENTION_DAYS,
  };
}
