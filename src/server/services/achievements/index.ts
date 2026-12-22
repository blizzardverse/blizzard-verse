import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { cols } from "@/server/db/collections";
import { ApiError } from "@/server/http/errors";
import { findPublishedGameDoc } from "@/server/services/games/public";

export const achievementBodySchema = z.strictObject({ id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/) });

/** Records an unlock once per player; the id must exist in the game's manifest. */
export async function recordAchievement(slug: string, anonIdHash: string, achievementId: string): Promise<{ unlocked: boolean }> {
  const game = await findPublishedGameDoc(slug);
  if (!game) throw new ApiError("not_found", "Game not found.");
  if (!(game.achievements ?? []).some((a) => a.id === achievementId)) throw new ApiError("not_found", "Unknown achievement.");
  const res = await (await cols.achievements()).updateOne(
    { gameId: game._id, achievementId, anonIdHash },
    { $setOnInsert: { _id: new ObjectId(), unlockedAt: new Date() } },
    { upsert: true },
  );
  return { unlocked: res.upsertedCount === 1 };
}
