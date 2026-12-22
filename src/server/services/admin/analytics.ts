import "server-only";
import type { Filter } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { ApiError } from "@/server/http/errors";
import { ANALYTICS_EVENTS, type AnalyticsDailyDoc, type AnalyticsEventName } from "@/server/models/types";
import { getDashboardMetrics, type DashboardMetrics } from "@/server/services/analytics/dashboard";
import type { AnalyticsReportDTO } from "./dto";
import { assertCan, oid, type AdminActor } from "./context";
import { gameTitleMap } from "./lookup";
import { dateRangeQuerySchema } from "./schemas";

const DAY = 86_400_000;
export const MAX_RANGE_DAYS = 366;

function day(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Inclusive UTC day range; defaults to the last 30 days, capped at 366 days. */
export function resolveRange(from?: string, to?: string, defaultDays = 30): { from: string; to: string; fromDate: Date; toDate: Date } {
  const today = new Date(`${day(new Date())}T00:00:00.000Z`);
  const toDate = to ? new Date(`${to}T00:00:00.000Z`) : today;
  let fromDate = from ? new Date(`${from}T00:00:00.000Z`) : new Date(toDate.getTime() - (defaultDays - 1) * DAY);
  if (Number.isNaN(toDate.getTime()) || Number.isNaN(fromDate.getTime())) throw new ApiError("validation_failed", "Invalid date range.");
  if (fromDate > toDate) throw new ApiError("validation_failed", "The start date must be before the end date.", { from: "Must be on or before the end date." });
  if ((toDate.getTime() - fromDate.getTime()) / DAY + 1 > MAX_RANGE_DAYS) fromDate = new Date(toDate.getTime() - (MAX_RANGE_DAYS - 1) * DAY);
  return { from: day(fromDate), to: day(toDate), fromDate, toDate };
}

export async function dashboardMetrics(ctx: AdminActor, rawQuery: unknown): Promise<DashboardMetrics> {
  assertCan(ctx, "analytics.read");
  const q = dateRangeQuerySchema.parse(rawQuery);
  const r = resolveRange(q.from, q.to);
  // Backend's range end is exclusive-of-time; pass end of the last day.
  return getDashboardMetrics({ from: r.fromDate, to: new Date(r.toDate.getTime() + DAY - 1) });
}

function isEvent(v: string | undefined): v is AnalyticsEventName {
  return !!v && (ANALYTICS_EVENTS as readonly string[]).includes(v);
}

export async function analyticsReport(ctx: AdminActor, rawQuery: unknown): Promise<AnalyticsReportDTO> {
  assertCan(ctx, "analytics.read");
  const q = dateRangeQuerySchema.parse(rawQuery);
  const r = resolveRange(q.from, q.to);
  const event = isEvent(q.event) ? q.event : null;
  const gameId = q.gameId ? oid(q.gameId) : null;
  const base: Filter<AnalyticsDailyDoc> = { day: { $gte: r.from, $lte: r.to } };
  if (gameId) base.gameId = gameId;
  const withEvent: Filter<AnalyticsDailyDoc> = event ? { ...base, name: event } : base;
  const daily = await cols.analyticsDaily();
  const opts = { maxTimeMS: queryTimeout() };
  const [byDay, byEvent, byGame, sessions, visitors] = await Promise.all([
    daily.aggregate<{ _id: string; count: number }>([{ $match: withEvent }, { $group: { _id: "$day", count: { $sum: "$count" } } }, { $sort: { _id: 1 } }, { $limit: 400 }], opts).toArray(),
    daily.aggregate<{ _id: string; count: number }>([{ $match: base }, { $group: { _id: "$name", count: { $sum: "$count" } } }, { $sort: { count: -1 } }, { $limit: 50 }], opts).toArray(),
    daily
      .aggregate<{ _id: AnalyticsDailyDoc["gameId"]; count: number }>(
        [{ $match: { ...withEvent, gameId: gameId ?? { $ne: null } } }, { $group: { _id: "$gameId", count: { $sum: "$count" } } }, { $sort: { count: -1 } }, { $limit: 25 }],
        opts,
      )
      .toArray(),
    daily
      .aggregate<{ n: number; ms: number }>([{ $match: { ...base, name: "game_session_end" } }, { $group: { _id: null, n: { $sum: "$count" }, ms: { $sum: { $ifNull: ["$totalDurationMs", 0] } } } }], opts)
      .toArray(),
    gameId
      ? Promise.resolve(null)
      : (await cols.analyticsVisitors()).aggregate<{ n: number }>([{ $match: { day: { $gte: r.from, $lte: r.to } } }, { $group: { _id: "$anonIdHash" } }, { $count: "n" }], opts).toArray(),
  ]);
  const titles = await gameTitleMap(byGame.map((g) => g._id).filter((x): x is NonNullable<typeof x> => Boolean(x)));
  const counts = new Map(byDay.map((d) => [d._id, d.count]));
  const series: { day: string; count: number }[] = [];
  for (let t = r.fromDate.getTime(); t <= r.toDate.getTime(); t += DAY) {
    const k = day(new Date(t));
    series.push({ day: k, count: counts.get(k) ?? 0 });
  }
  const s = sessions[0];
  const gameRef = gameId ? (await gameTitleMap([gameId])).get(gameId.toHexString()) : null;
  return {
    from: r.from,
    to: r.to,
    event,
    game: gameRef ? { id: gameRef.id, label: gameRef.title } : null,
    daily: series,
    byEvent: byEvent.map((e) => ({ name: e._id, count: e.count })),
    byGame: byGame.map((g) => ({ id: g._id?.toHexString() ?? null, title: g._id ? (titles.get(g._id.toHexString())?.title ?? "(deleted game)") : "—", count: g.count })),
    totals: {
      events: series.reduce((a, b) => a + b.count, 0),
      uniqueVisitors: visitors ? (visitors[0]?.n ?? 0) : -1,
      sessions: s?.n ?? 0,
      avgSessionMs: s && s.n > 0 && s.ms > 0 ? Math.round(s.ms / s.n) : null,
    },
  };
}

function csvCell(v: string | number | null): string {
  if (v === null) return "";
  const s = String(v);
  // Neutralize spreadsheet formula injection and quote when needed.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** CSV of daily rollups (day, event, game, count, totalDurationMs). Bounded to 50k rows. */
export async function analyticsCsv(ctx: AdminActor, rawQuery: unknown): Promise<{ filename: string; body: string }> {
  assertCan(ctx, "analytics.read");
  const q = dateRangeQuerySchema.parse(rawQuery);
  const r = resolveRange(q.from, q.to);
  const filter: Filter<AnalyticsDailyDoc> = { day: { $gte: r.from, $lte: r.to } };
  if (isEvent(q.event)) filter.name = q.event;
  if (q.gameId) filter.gameId = oid(q.gameId);
  const rows = await (await cols.analyticsDaily()).find(filter, { maxTimeMS: queryTimeout() * 2 }).sort({ day: 1, name: 1 }).limit(50_000).toArray();
  const titles = await gameTitleMap(rows.map((x) => x.gameId).filter((x): x is NonNullable<typeof x> => Boolean(x)));
  const lines = ["day,event,game_slug,game_title,count,total_duration_ms"];
  for (const x of rows) {
    const g = x.gameId ? titles.get(x.gameId.toHexString()) : undefined;
    lines.push([x.day, x.name, g?.slug ?? null, g?.title ?? null, x.count, x.totalDurationMs ?? null].map(csvCell).join(","));
  }
  return { filename: `blizzardverse-analytics-${r.from}-to-${r.to}.csv`, body: `${lines.join("\r\n")}\r\n` };
}
