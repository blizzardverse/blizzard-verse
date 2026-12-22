import "server-only";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import type { ReviewDTO } from "@/types/dto";
import { clampInt, parseObjectId } from "@/server/services/shared/ids";
import { hex, iso } from "@/server/services/shared/mappers";

export async function listVisibleReviews(gameId: string, limit = 20): Promise<ReviewDTO[]> {
  const id = parseObjectId(gameId);
  if (!id) return [];
  const docs = await (await cols.reviews())
    .find(
      { gameId: id, status: "visible" },
      { projection: { _id: 1, nickname: 1, rating: 1, comment: 1, createdAt: 1 }, sort: { createdAt: -1 }, maxTimeMS: queryTimeout() },
    )
    .limit(clampInt(limit, 1, 50, 20))
    .toArray();
  return docs.map((r) => ({
    id: hex(r._id),
    nickname: r.nickname ?? null,
    rating: r.rating,
    comment: r.comment ?? null,
    createdAt: iso(r.createdAt) ?? new Date(0).toISOString(),
  }));
}
