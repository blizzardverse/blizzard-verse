import "server-only";
import type { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";

export const KEEP_HOMEPAGE_VERSIONS = 30;

/**
 * Retention for data without TTL indexes: player content of deleted games,
 * old superseded homepage versions and used reset tokens. (Sessions, score
 * sessions, raw analytics and visitor uniques expire via TTL indexes.)
 */
export async function pruneHistory(now: Date = new Date()): Promise<Record<string, number>> {
  const existing = new Set((await (await cols.games()).distinct("_id")).map((id: ObjectId) => id.toHexString()));
  const orphanIds = async (ids: ObjectId[]) => ids.filter((id) => !existing.has(id.toHexString())).slice(0, 5000);

  const [reviews, reports, leaderboard, achievements] = await Promise.all([cols.reviews(), cols.reports(), cols.leaderboard(), cols.achievements()]);
  const out: Record<string, number> = {};
  out.reviews = (await reviews.deleteMany({ gameId: { $in: await orphanIds(await reviews.distinct("gameId")) } })).deletedCount;
  out.reports = (await reports.deleteMany({ gameId: { $in: await orphanIds(await reports.distinct("gameId")) } })).deletedCount;
  out.leaderboard = (await leaderboard.deleteMany({ gameId: { $in: await orphanIds(await leaderboard.distinct("gameId")) } })).deletedCount;
  out.achievements = (await achievements.deleteMany({ gameId: { $in: await orphanIds(await achievements.distinct("gameId")) } })).deletedCount;

  const configs = await cols.homepageConfigs();
  const keep = await configs.find({ status: "superseded" }, { projection: { _id: 1 }, sort: { version: -1 } }).limit(KEEP_HOMEPAGE_VERSIONS).toArray();
  out.homepageVersions = (await configs.deleteMany({ status: "superseded", _id: { $nin: keep.map((k) => k._id) } })).deletedCount;

  out.resetTokens = (await (await cols.passwordResets()).deleteMany({ usedAt: { $ne: null, $lt: new Date(now.getTime() - 86400_000) } })).deletedCount;
  return out;
}
