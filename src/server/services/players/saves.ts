import "server-only";
import { MongoServerError, type ObjectId } from "mongodb";
import { z } from "zod";
import { gameBySlug } from "@/content/catalog";
import { safeJsonParse } from "@/lib/security/json";
import { cols } from "@/server/db/collections";
import { ApiError } from "@/server/http/errors";
import type { PlayerSaveDoc } from "@/server/models/types";

/** A save is what a game would keep in the browser, so the same limit applies. */
export const SAVE_BYTES = 32 * 1024;
export const saveSchema = z.strictObject({ data: z.record(z.string(), z.unknown()), at: z.number().int().min(0).max(8.64e15) });

/** `at` is the moment the device saved it, in milliseconds. */
export interface SaveDTO { slug: string; data: unknown; at: number }
const toSave = (d: PlayerSaveDoc): SaveDTO => ({ slug: d.slug, data: safeJsonParse(d.data, { maxBytes: SAVE_BYTES, maxDepth: 32 }), at: d.at.getTime() });

/** Only games of this site have saves here, so nobody can use the account as a file store. */
function known(slug: string): string {
  if (!gameBySlug(slug)) throw new ApiError("not_found", "Not found.");
  return slug;
}

export async function listSaves(playerId: ObjectId): Promise<SaveDTO[]> {
  return (await (await cols.playerSaves()).find({ playerId }).limit(200).toArray()).map(toSave);
}

export async function getSave(playerId: ObjectId, slug: string): Promise<SaveDTO | null> {
  const d = await (await cols.playerSaves()).findOne({ playerId, slug: known(slug) });
  return d ? toSave(d) : null;
}

/** Keeps the newest save. `kept` is false when the account already had a newer one, from another device. */
export async function putSave(playerId: ObjectId, slug: string, input: z.infer<typeof saveSchema>, now = new Date()): Promise<{ kept: boolean }> {
  const text = JSON.stringify(input.data);
  if (Buffer.byteLength(text) > SAVE_BYTES) throw new ApiError("payload_too_large", "This save is too large.");
  const at = new Date(Math.min(input.at, now.getTime() + 60_000)); // a clock that runs ahead must not win forever
  try {
    await (await cols.playerSaves()).updateOne({ playerId, slug: known(slug), at: { $lte: at } }, { $set: { data: text, at, updatedAt: now } }, { upsert: true });
    return { kept: true };
  } catch (err) {
    if (err instanceof MongoServerError && err.code === 11000) return { kept: false }; // one save per game: the newer one stays
    throw err;
  }
}
