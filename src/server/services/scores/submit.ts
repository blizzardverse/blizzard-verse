import "server-only";
import { MongoServerError, ObjectId } from "mongodb";
import { z } from "zod";
import { env } from "@/config/env";
import { cols } from "@/server/db/collections";
import { ApiError } from "@/server/http/errors";
import { logger } from "@/server/logger";
import { randomToken } from "@/server/security/crypto";
import { recordSecurityEvent } from "@/server/security/detection";
import type { ScoreResultDTO, ScoreSessionDTO } from "@/types/dto";
import { findPublishedGameDoc } from "@/server/services/games/public";
import { getSiteSettings } from "@/server/services/settings";
import { NICKNAME_MAX, sanitizeNickname } from "@/server/services/shared/text";
import { rankForScore } from "./public";
import { signScoreToken, verifyScoreToken } from "./token";
import { checkScore } from "./validate";

export const SCORE_SESSION_TTL_MS = 6 * 60 * 60 * 1000;

export const scoreBodySchema = z.strictObject({
  token: z.string().min(10).max(1024),
  score: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  durationMs: z.number().int().min(0).max(7 * 24 * 3600 * 1000),
  /** Game-defined extras; accepted for forward compatibility but never stored. */
  stats: z.unknown().optional(),
  /** Game-specific replay; only interpreted for scoring.replay games (bounded by the body size limit). */
  replay: z.unknown().optional(),
  nickname: z.string().max(NICKNAME_MAX * 4).optional().nullable(),
});
export type ScoreBody = z.infer<typeof scoreBodySchema>;

/**
 * A run the player continued by watching a rewarded ad (SDK v2 sets
 * stats.continued; the host forces it when it granted a reward). Such runs are
 * stored for the player's history but never verified and never ranked, so an
 * ad-bought extra life can't buy a leaderboard place.
 */
export function isContinuedRun(stats: unknown): boolean {
  if (typeof stats !== "object" || stats === null) return false;
  const v: unknown = Reflect.get(stats, "continued");
  return v === true || v === 1;
}

async function scoringGame(slug: string) {
  const settings = await getSiteSettings();
  if (!settings.leaderboards.enabled) throw new ApiError("forbidden", "Leaderboards are currently disabled.");
  const game = await findPublishedGameDoc(slug);
  if (!game) throw new ApiError("not_found", "Game not found.");
  if (!game.scoring?.enabled) throw new ApiError("bad_request", "This game does not record scores.");
  return game;
}

export async function createScoreSession(slug: string, anonIdHash: string): Promise<ScoreSessionDTO> {
  const game = await scoringGame(slug);
  const now = Date.now();
  const nonce = randomToken(24);
  const expiresAt = now + SCORE_SESSION_TTL_MS;
  await (await cols.scoreSessions()).insertOne({
    _id: new ObjectId(),
    nonce,
    gameId: game._id,
    anonIdHash,
    startedAt: new Date(now),
    usedAt: null,
    expiresAt: new Date(expiresAt),
  });
  const token = signScoreToken({ v: 1, n: nonce, g: game._id.toHexString(), a: anonIdHash, s: now, e: expiresAt }, env().SCORE_SIGNING_SECRET);
  return { token, expiresAt: new Date(expiresAt).toISOString() };
}

const INVALID_SESSION = "Your score session is invalid or has expired. Start a new game to submit a score.";

export async function submitScore(input: { slug: string; anonIdHash: string; body: ScoreBody; ipHash?: string | null }): Promise<ScoreResultDTO> {
  const game = await scoringGame(input.slug);
  const { body } = input;
  const now = Date.now();

  const verified = verifyScoreToken(body.token, env().SCORE_SIGNING_SECRET, now);
  if (!verified.ok) throw new ApiError("bad_request", INVALID_SESSION);
  const p = verified.payload;
  if (p.g !== game._id.toHexString() || p.a !== input.anonIdHash) throw new ApiError("bad_request", INVALID_SESSION);

  // Single use: atomically claim the stored nonce.
  const session = await (await cols.scoreSessions()).findOneAndUpdate(
    { nonce: p.n, gameId: game._id, anonIdHash: input.anonIdHash, usedAt: null, expiresAt: { $gt: new Date(now) } },
    { $set: { usedAt: new Date(now) } },
    { returnDocument: "before" },
  );
  if (!session) throw new ApiError("conflict", "This score was already submitted or the session expired.");

  const check = checkScore({
    score: body.score,
    durationMs: body.durationMs,
    startedAt: session.startedAt.getTime(),
    now,
    scoring: game.scoring,
    replay: body.replay ?? undefined,
  });

  const continued = isContinuedRun(body.stats);
  const storedFlags = [...check.hard, ...check.flags, ...(continued ? ["continued"] : [])];
  const nickname = sanitizeNickname(body.nickname);
  try {
    await (await cols.leaderboard()).insertOne({
      _id: new ObjectId(),
      gameId: game._id,
      anonIdHash: input.anonIdHash,
      nickname,
      score: body.score,
      durationMs: body.durationMs,
      verified: check.verified && !continued,
      status: check.status,
      flags: storedFlags,
      sessionNonce: p.n,
      createdAt: new Date(now),
      reviewedBy: null,
    });
  } catch (err) {
    if (err instanceof MongoServerError && err.code === 11000) throw new ApiError("conflict", "This score was already submitted.");
    throw err;
  }
  if (check.status !== "accepted") logger.info("score_not_accepted", { game: game.slug, status: check.status, flags: [...check.hard, ...check.flags].join(",") });
  // Security hook (stream B): flagged/rejected scores, attributed to the (already hashed) anon id.
  if (check.status !== "accepted") void recordSecurityEvent({ type: "score.flagged", severity: check.status === "rejected" ? "low" : "info", ipHash: input.ipHash ?? null, meta: { status: check.status, anon: input.anonIdHash.slice(0, 32), game: game.slug.slice(0, 80), flags: [...check.hard, ...check.flags].join(",").slice(0, 120) } });

  if (check.status === "rejected") {
    return { accepted: false, verified: false, status: "rejected", rank: null, message: "This score could not be accepted." };
  }
  if (check.status === "flagged") {
    return { accepted: true, verified: check.verified, status: "flagged", rank: null, message: "Score received. It will appear on the leaderboard after review." };
  }
  if (continued) {
    return { accepted: true, verified: false, status: "accepted", rank: null, message: "Score saved. Continued runs aren't ranked on the leaderboard." };
  }
  const rank = await rankForScore(game._id, body.score, game.scoring.lowerIsBetter, input.anonIdHash);
  return {
    accepted: true,
    verified: check.verified,
    status: "accepted",
    rank,
    message: check.verified ? "Verified score saved." : "Score saved.",
  };
}
