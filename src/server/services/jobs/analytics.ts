import "server-only";
import { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import type { AnalyticsEventName } from "@/server/models/types";

/**
 * Verifies daily rollups against raw events for the last `days` UTC days
 * (raw events exist only within the retention window). Rollups are only ever
 * raised to the raw count — never lowered — so a crash between the raw insert
 * and the $inc is repaired, while counts older than raw retention are kept.
 */
export async function rollupAnalytics(now: Date = new Date(), days = 2): Promise<{ checked: number; corrected: number }> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (days - 1)));
  const raw = await (await cols.analyticsEvents())
    .aggregate<{ _id: { day: string; name: AnalyticsEventName; gameId: ObjectId | null; categoryId: ObjectId | null }; count: number }>(
      [
        { $match: { createdAt: { $gte: start, $lte: now } } },
        {
          $group: {
            _id: { day: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "UTC" } }, name: "$name", gameId: { $ifNull: ["$gameId", null] }, categoryId: { $ifNull: ["$categoryId", null] } },
            count: { $sum: 1 },
          },
        },
        { $limit: 50000 },
      ],
      { allowDiskUse: true, maxTimeMS: 60_000 },
    )
    .toArray();
  const daily = await cols.analyticsDaily();
  let corrected = 0;
  for (const r of raw) {
    const filter = { day: r._id.day, name: r._id.name, gameId: r._id.gameId, categoryId: r._id.categoryId };
    const res = await daily.updateOne(
      { ...filter, $or: [{ count: { $lt: r.count } }, { count: { $exists: false } }] },
      { $set: { count: r.count } },
    );
    if (res.modifiedCount === 1) corrected++;
    else if (!(await daily.findOne(filter, { projection: { _id: 1 } }))) {
      await daily.updateOne(filter, { $setOnInsert: { _id: new ObjectId(), count: r.count } }, { upsert: true });
      corrected++;
    }
  }
  return { checked: raw.length, corrected };
}

