import "server-only";
import type { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";

export function buildSearchText(title: string, tagNames: string[], categoryName: string | null): string {
  return [title, ...tagNames, categoryName ?? ""].join(" ").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 1000);
}

/**
 * Recompute the denormalized `searchText` for the given games (after a tag or
 * category rename/removal). Bounded: callers pass at most a few hundred ids;
 * processed in batches.
 */
export async function refreshSearchText(gameIds: ObjectId[]): Promise<void> {
  if (gameIds.length === 0) return;
  const games = await cols.games();
  const [categories, tags] = await Promise.all([cols.categories(), cols.tags()]);
  for (let i = 0; i < gameIds.length; i += 100) {
    const batch = gameIds.slice(i, i + 100);
    const docs = await games
      .find({ _id: { $in: batch } }, { projection: { title: 1, tagIds: 1, categoryId: 1 }, maxTimeMS: queryTimeout() })
      .toArray();
    const tagIds = [...new Set(docs.flatMap((d) => d.tagIds.map((t) => t.toHexString())))];
    const catIds = [...new Set(docs.map((d) => d.categoryId?.toHexString()).filter((x): x is string => Boolean(x)))];
    const [tagDocs, catDocs] = await Promise.all([
      tags.find({ _id: { $in: docs.flatMap((d) => d.tagIds) } }, { projection: { name: 1 }, maxTimeMS: queryTimeout() }).limit(tagIds.length || 1).toArray(),
      categories
        .find({ _id: { $in: docs.map((d) => d.categoryId).filter((x): x is ObjectId => x !== null) } }, { projection: { name: 1 }, maxTimeMS: queryTimeout() })
        .limit(catIds.length || 1)
        .toArray(),
    ]);
    const tagName = new Map(tagDocs.map((t) => [t._id.toHexString(), t.name]));
    const catName = new Map(catDocs.map((c) => [c._id.toHexString(), c.name]));
    const ops = docs.map((d) => ({
      updateOne: {
        filter: { _id: d._id },
        update: {
          $set: {
            searchText: buildSearchText(
              d.title,
              d.tagIds.map((t) => tagName.get(t.toHexString())).filter((x): x is string => Boolean(x)),
              d.categoryId ? (catName.get(d.categoryId.toHexString()) ?? null) : null,
            ),
          },
        },
      },
    }));
    if (ops.length) await games.bulkWrite(ops, { ordered: false });
  }
}
