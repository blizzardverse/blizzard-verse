import "server-only";
import type { Document, ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import type { LeaderboardRowDTO } from "@/types/dto";
import { clampInt, parseObjectId } from "@/server/services/shared/ids";
import { iso } from "@/server/services/shared/mappers";

/**
 * Leaderboard = each player's best ACCEPTED score (flagged/rejected never
 * show). `verified` marks entries proven by deterministic replay; with
 * `verifiedOnly` only those are ranked.
 */
export async function getLeaderboard(gameId: string, opts: { verifiedOnly?: boolean; limit?: number } = {}): Promise<LeaderboardRowDTO[]> {
  const id = parseObjectId(gameId);
  if (!id) return [];
  const game = await (await cols.games()).findOne({ _id: id }, { projection: { scoring: 1 }, maxTimeMS: queryTimeout() });
  if (!game?.scoring?.enabled) return [];
  const dir = game.scoring.lowerIsBetter ? 1 : -1;
  // Runs continued via a rewarded ad (flag "continued") are saved but never ranked.
  const match: Document = { gameId: id, status: "accepted", flags: { $ne: "continued" } };
  if (opts.verifiedOnly) match.verified = true;
  const rows = await (await cols.leaderboard())
    .aggregate<{ nickname: string; score: number; verified: boolean; createdAt: Date }>(
      [
        { $match: match },
        { $sort: { score: dir, createdAt: 1 } },
        { $limit: 5000 },
        { $group: { _id: "$anonIdHash", nickname: { $first: "$nickname" }, score: { $first: "$score" }, verified: { $first: "$verified" }, createdAt: { $first: "$createdAt" } } },
        { $sort: { score: dir, createdAt: 1 } },
        { $limit: clampInt(opts.limit, 1, 100, 25) },
      ],
      { maxTimeMS: queryTimeout() },
    )
    .toArray();
  return rows.map((r, i) => ({ rank: i + 1, nickname: r.nickname, score: r.score, verified: r.verified, createdAt: iso(r.createdAt) ?? new Date(0).toISOString() }));
}

/** 1-based rank a score would have among players' best accepted scores. */
export async function rankForScore(gameId: ObjectId, score: number, lowerIsBetter: boolean, anonIdHash: string): Promise<number> {
  const better = lowerIsBetter ? { $lt: score } : { $gt: score };
  const res = await (await cols.leaderboard())
    .aggregate<{ n: number }>(
      [
        { $match: { gameId, status: "accepted", flags: { $ne: "continued" }, score: better, anonIdHash: { $ne: anonIdHash } } },
        { $group: { _id: "$anonIdHash" } },
        { $count: "n" },
      ],
      { maxTimeMS: queryTimeout() },
    )
    .next();
  return (res?.n ?? 0) + 1;
}
