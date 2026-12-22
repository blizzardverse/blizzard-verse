import "server-only";
import { MongoBulkWriteError, MongoServerError, ObjectId, type AnyBulkWriteOperation } from "mongodb";
import { z } from "zod";
import { cols } from "@/server/db/collections";
import { logger } from "@/server/logger";
import { ANALYTICS_EVENTS, type AnalyticsDailyDoc, type AnalyticsEventDoc, type AnalyticsEventName } from "@/server/models/types";
import { redisClient } from "@/server/security/rate-limit";
import { publishedGameFilter } from "@/server/services/games/public";
import { utcDay } from "@/server/services/shared/mappers";

const slug = z.string().regex(/^[a-z0-9-]{1,80}$/);
const propKey = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/);
const propValue = z.union([z.string().max(200), z.number().finite(), z.boolean()]);

export const eventsBodySchema = z.strictObject({
  consent: z.boolean().optional(),
  events: z
    .array(
      z.strictObject({
        eventId: z.uuid(),
        name: z.enum(ANALYTICS_EVENTS),
        gameSlug: slug.optional().nullable(),
        categorySlug: slug.optional().nullable(),
        props: z.record(propKey, propValue).optional().nullable(),
      }),
    )
    .min(1)
    .max(20),
});
export type EventsBody = z.infer<typeof eventsBodySchema>;

/** session_end durations above this are treated as idle tabs and capped. */
export const MAX_SESSION_MS = 4 * 60 * 60 * 1000;
export const LAUNCH_DEDUPE_SECONDS = 30 * 60;

export function boundedDuration(props: Record<string, string | number | boolean> | null | undefined): number {
  const v = props?.durationMs;
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return 0;
  return Math.min(Math.round(v), MAX_SESSION_MS);
}

function cleanProps(props: Record<string, string | number | boolean> | null | undefined): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!props) return out;
  for (const [k, v] of Object.entries(props).slice(0, 10)) out[k] = typeof v === "string" ? v.slice(0, 200) : v;
  if (typeof out.query === "string") out.query = out.query.toLowerCase().trim().slice(0, 60);
  return out;
}

/** true if this launch should be counted (first per anon+game per 30 minutes). */
async function claimLaunch(gameId: ObjectId, anonIdHash: string, now: Date): Promise<boolean> {
  const redis = redisClient();
  if (redis) {
    try {
      const res = await redis.set(`bv:launch:${gameId.toHexString()}:${anonIdHash}`, "1", "EX", LAUNCH_DEDUPE_SECONDS, "NX");
      return res === "OK";
    } catch (err) {
      logger.warn("launch_dedupe_redis_failed", { error: err instanceof Error ? err.message : "unknown" });
    }
  }
  const since = new Date(now.getTime() - LAUNCH_DEDUPE_SECONDS * 1000);
  const prior = await (await cols.analyticsEvents()).countDocuments(
    { name: "game_launch", anonIdHash, gameId, createdAt: { $gte: since, $lt: now } },
    { limit: 1 },
  );
  return prior === 0;
}

export interface IngestResult {
  accepted: number;
  duplicates: number;
  ignored: number;
}

/**
 * First-party analytics: validated names only, slugs mapped to ids
 * server-side, raw events deduplicated by eventId (unique index), daily
 * rollups incremented only for newly inserted events.
 */
export async function ingestEvents(body: EventsBody, anonIdHash: string, now: Date = new Date()): Promise<IngestResult> {
  if (body.consent === false) return { accepted: 0, duplicates: 0, ignored: body.events.length };

  const gameSlugs = [...new Set(body.events.flatMap((e) => (e.gameSlug ? [e.gameSlug] : [])))];
  const catSlugs = [...new Set(body.events.flatMap((e) => (e.categorySlug ? [e.categorySlug] : [])))];
  const [games, cats] = await Promise.all([
    gameSlugs.length
      ? (await cols.games()).find({ $and: [{ slug: { $in: gameSlugs } }, publishedGameFilter(now)] }, { projection: { _id: 1, slug: 1, categoryId: 1 } }).limit(20).toArray()
      : Promise.resolve([]),
    catSlugs.length ? (await cols.categories()).find({ slug: { $in: catSlugs } }, { projection: { _id: 1, slug: 1 } }).limit(20).toArray() : Promise.resolve([]),
  ]);
  const gameBySlug = new Map(games.map((g) => [g.slug, g]));
  const catBySlug = new Map(cats.map((c) => [c.slug, c._id]));

  const docs: AnalyticsEventDoc[] = [];
  let ignored = 0;
  for (const e of body.events) {
    const game = e.gameSlug ? gameBySlug.get(e.gameSlug) : undefined;
    // Events that reference an unknown/unpublished game are dropped.
    if (e.gameSlug && !game) {
      ignored++;
      continue;
    }
    const categoryId = e.categorySlug ? (catBySlug.get(e.categorySlug) ?? null) : (game?.categoryId ?? null);
    docs.push({
      _id: new ObjectId(),
      eventId: e.eventId.toLowerCase(),
      name: e.name,
      anonIdHash,
      gameId: game?._id ?? null,
      categoryId,
      props: cleanProps(e.props),
      createdAt: now,
    });
  }
  if (docs.length === 0) return { accepted: 0, duplicates: 0, ignored };

  const events = await cols.analyticsEvents();
  let inserted: AnalyticsEventDoc[] = docs;
  try {
    await events.insertMany(docs, { ordered: false });
  } catch (err) {
    if (err instanceof MongoBulkWriteError) {
      const errs = Array.isArray(err.writeErrors) ? err.writeErrors : [err.writeErrors];
      if (errs.some((w) => w.code !== 11000)) throw err;
      const failed = new Set(errs.map((w) => w.index));
      inserted = docs.filter((_, i) => !failed.has(i));
    } else if (err instanceof MongoServerError && err.code === 11000) {
      inserted = [];
    } else throw err;
  }
  const duplicates = docs.length - inserted.length;
  if (inserted.length === 0) return { accepted: 0, duplicates, ignored };

  const day = utcDay(now);
  const rollups = new Map<string, { name: AnalyticsEventName; gameId: ObjectId | null; categoryId: ObjectId | null; count: number; duration: number }>();
  for (const d of inserted) {
    const key = `${d.name}|${d.gameId?.toHexString() ?? ""}|${d.categoryId?.toHexString() ?? ""}`;
    const r = rollups.get(key) ?? { name: d.name, gameId: d.gameId ?? null, categoryId: d.categoryId ?? null, count: 0, duration: 0 };
    r.count++;
    if (d.name === "game_session_end") r.duration += boundedDuration(d.props);
    rollups.set(key, r);
  }
  const ops: AnyBulkWriteOperation<AnalyticsDailyDoc>[] = [...rollups.values()].map((r) => ({
    updateOne: {
      filter: { day, name: r.name, gameId: r.gameId, categoryId: r.categoryId },
      update: {
        $inc: r.name === "game_session_end" ? { count: r.count, totalDurationMs: r.duration } : { count: r.count },
        $setOnInsert: { _id: new ObjectId() },
      },
      upsert: true,
    },
  }));
  await (await cols.analyticsDaily()).bulkWrite(ops, { ordered: false });

  await Promise.all([
    (await cols.analyticsVisitors()).updateOne({ day, anonIdHash }, { $setOnInsert: { _id: new ObjectId(), createdAt: now } }, { upsert: true }),
    (await cols.anonSessions()).updateOne(
      { anonIdHash },
      { $set: { lastSeenAt: now }, $setOnInsert: { _id: new ObjectId(), firstSeenAt: now }, $inc: { sessions: inserted.filter((d) => d.name === "game_session_start").length } },
      { upsert: true },
    ),
  ]);

  const gamesCol = await cols.games();
  const launchedInBatch = new Set<string>();
  for (const d of inserted) {
    if (!d.gameId) continue;
    if (d.name === "game_launch") {
      const k = d.gameId.toHexString();
      if (launchedInBatch.has(k)) continue;
      launchedInBatch.add(k);
      if (await claimLaunch(d.gameId, anonIdHash, now)) await gamesCol.updateOne({ _id: d.gameId }, { $inc: { "stats.plays": 1 } });
    } else if (d.name === "favorite_added") {
      await gamesCol.updateOne({ _id: d.gameId }, { $inc: { "stats.favorites": 1 } });
    } else if (d.name === "favorite_removed") {
      await gamesCol.updateOne({ _id: d.gameId, "stats.favorites": { $gt: 0 } }, { $inc: { "stats.favorites": -1 } });
    }
  }
  return { accepted: inserted.length, duplicates, ignored };
}
