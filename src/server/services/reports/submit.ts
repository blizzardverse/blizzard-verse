import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { cols } from "@/server/db/collections";
import { ApiError } from "@/server/http/errors";
import { findPublishedGameDoc } from "@/server/services/games/public";
import { plainText } from "@/server/services/shared/text";

export const REPORT_REASONS = ["broken", "inappropriate", "copyright", "performance", "other"] as const;

export const reportBodySchema = z.strictObject({
  reason: z.enum(REPORT_REASONS),
  details: z.string().max(1000).optional().nullable(),
  website: z.string().max(500).optional().default(""),
});
export type ReportBody = z.infer<typeof reportBodySchema>;

/**
 * Player report. One OPEN report per player per game and reason: repeats
 * update the details instead of piling up duplicates.
 */
export async function submitReport(input: { slug: string; anonIdHash: string; ipHash: string; body: ReportBody }): Promise<{ received: true }> {
  if (input.body.website && input.body.website.trim() !== "") return { received: true };
  const game = await findPublishedGameDoc(input.slug);
  if (!game) throw new ApiError("not_found", "Game not found.");
  const details = input.body.details ? plainText(input.body.details, 1000, { multiline: true }) || null : null;
  await (await cols.reports()).updateOne(
    { gameId: game._id, anonIdHash: input.anonIdHash, reason: input.body.reason, status: "open" },
    {
      $set: { details, ipHash: input.ipHash },
      $setOnInsert: { _id: new ObjectId(), gameId: game._id, anonIdHash: input.anonIdHash, reason: input.body.reason, status: "open", createdAt: new Date() },
    },
    { upsert: true },
  );
  return { received: true };
}
