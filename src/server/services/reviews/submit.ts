import "server-only";
import { MongoServerError, ObjectId } from "mongodb";
import { z } from "zod";
import { cols } from "@/server/db/collections";
import { ApiError } from "@/server/http/errors";
import type { ReviewDoc } from "@/server/models/types";
import { findPublishedGameDoc } from "@/server/services/games/public";
import { getSiteSettings } from "@/server/services/settings";
import { containsLink, containsProfanity, plainText, NICKNAME_MAX, sanitizeNickname } from "@/server/services/shared/text";
import { applyReviewStatsDelta, reviewStatsDelta } from "./stats";

export const reviewBodySchema = z.strictObject({
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(2000).optional().nullable(),
  nickname: z.string().max(NICKNAME_MAX * 4).optional().nullable(),
  /** Honeypot: real browsers leave it empty. */
  website: z.string().max(500).optional().default(""),
});
export type ReviewBody = z.infer<typeof reviewBodySchema>;

export const COMMENT_MAX = 500;

export interface ReviewResult {
  status: "visible" | "pending";
}

export function isSuspiciousReview(comment: string | null, nickname: string | null): boolean {
  return (!!comment && (containsLink(comment) || containsProfanity(comment))) || (!!nickname && containsProfanity(nickname));
}

/**
 * One review per anonymous player per game (upsert). Ratings counted in game
 * stats only while visible; the stats delta is applied exactly once per
 * successful write via an optimistic compare-and-set on the previous values.
 */
export async function submitReview(input: { slug: string; anonIdHash: string; ipHash: string; body: ReviewBody }): Promise<ReviewResult> {
  const { body } = input;
  // Honeypot hit: pretend success, store nothing.
  if (body.website && body.website.trim() !== "") return { status: "pending" };

  const game = await findPublishedGameDoc(input.slug);
  if (!game) throw new ApiError("not_found", "Game not found.");
  const settings = await getSiteSettings();

  const comment = body.comment ? plainText(body.comment, COMMENT_MAX, { multiline: true }) || null : null;
  const rawNick = body.nickname ? plainText(body.nickname, NICKNAME_MAX * 2) : "";
  const nickname = rawNick ? sanitizeNickname(rawNick) : null;
  const status: ReviewDoc["status"] = settings.reviews.requireModeration || isSuspiciousReview(comment, rawNick || null) ? "pending" : "visible";

  const reviews = await cols.reviews();
  const now = new Date();
  for (let attempt = 0; attempt < 4; attempt++) {
    const existing = await reviews.findOne({ gameId: game._id, anonIdHash: input.anonIdHash });
    if (!existing) {
      try {
        await reviews.insertOne({
          _id: new ObjectId(),
          gameId: game._id,
          anonIdHash: input.anonIdHash,
          rating: body.rating,
          comment,
          nickname,
          status,
          ipHash: input.ipHash,
          createdAt: now,
          updatedAt: now,
        });
      } catch (err) {
        if (err instanceof MongoServerError && err.code === 11000) continue; // concurrent first review: retry as update
        throw err;
      }
      await applyReviewStatsDelta(game._id, reviewStatsDelta(null, { rating: body.rating, status }));
      return { status: status === "visible" ? "visible" : "pending" };
    }
    // A moderator-hidden review stays hidden when the player edits it.
    const nextStatus: ReviewDoc["status"] = existing.status === "hidden" ? "hidden" : status;
    const res = await reviews.updateOne(
      { _id: existing._id, rating: existing.rating, status: existing.status, updatedAt: existing.updatedAt },
      { $set: { rating: body.rating, comment, nickname, status: nextStatus, ipHash: input.ipHash, updatedAt: now } },
    );
    if (res.modifiedCount === 1) {
      await applyReviewStatsDelta(game._id, reviewStatsDelta(existing, { rating: body.rating, status: nextStatus }));
      return { status: nextStatus === "visible" ? "visible" : "pending" };
    }
  }
  throw new ApiError("conflict", "Your review changed at the same time; please try again.");
}
