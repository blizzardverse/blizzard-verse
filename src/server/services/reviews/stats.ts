import "server-only";
import type { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import type { ReviewDoc } from "@/server/models/types";

/**
 * Game rating stats (stats.ratingSum / stats.ratingCount) only count VISIBLE
 * reviews. Every change to a review's rating or status must apply the delta
 * from `reviewStatsDelta(before, after)` — including admin moderation.
 */
export type ReviewRatingState = Pick<ReviewDoc, "rating" | "status"> | null;

export function reviewStatsDelta(before: ReviewRatingState, after: ReviewRatingState): { sum: number; count: number } {
  const b = before && before.status === "visible" ? before.rating : null;
  const a = after && after.status === "visible" ? after.rating : null;
  return { sum: (a ?? 0) - (b ?? 0), count: (a === null ? 0 : 1) - (b === null ? 0 : 1) };
}

export async function applyReviewStatsDelta(gameId: ObjectId, delta: { sum: number; count: number }): Promise<void> {
  if (delta.sum === 0 && delta.count === 0) return;
  await (await cols.games()).updateOne({ _id: gameId }, { $inc: { "stats.ratingSum": delta.sum, "stats.ratingCount": delta.count } });
}

/** Full recomputation from the reviews collection (repair / verification). */
export async function recomputeGameRatingStats(gameId: ObjectId): Promise<{ sum: number; count: number }> {
  const [row] = await (await cols.reviews())
    .aggregate<{ sum: number; count: number }>([{ $match: { gameId, status: "visible" } }, { $group: { _id: null, sum: { $sum: "$rating" }, count: { $sum: 1 } } }])
    .toArray();
  const res = { sum: row?.sum ?? 0, count: row?.count ?? 0 };
  await (await cols.games()).updateOne({ _id: gameId }, { $set: { "stats.ratingSum": res.sum, "stats.ratingCount": res.count } });
  return res;
}
