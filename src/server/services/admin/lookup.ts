import "server-only";
import type { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import type { GameDoc } from "@/server/models/types";
import type { GameRefDTO } from "./dto";
import { assertCanAny, escapeRegex, type AdminActor } from "./context";

const REF_PROJECTION = { title: 1, slug: 1, status: 1, "images.thumbnail": 1 } as const;

function toRef(g: Pick<GameDoc, "_id" | "title" | "slug" | "status" | "images">): GameRefDTO {
  return { id: g._id.toHexString(), title: g.title, slug: g.slug, status: g.status, thumbnail: g.images?.thumbnail ?? null };
}

/** Resolve ids to refs, preserving order and dropping missing games. */
export async function gameRefsByIds(ids: ObjectId[]): Promise<GameRefDTO[]> {
  if (ids.length === 0) return [];
  const docs = await (await cols.games()).find({ _id: { $in: ids.slice(0, 200) } }, { projection: REF_PROJECTION, maxTimeMS: queryTimeout() }).limit(200).toArray();
  const byId = new Map(docs.map((d) => [d._id.toHexString(), d]));
  return ids.map((id) => byId.get(id.toHexString())).filter((d): d is GameDoc => Boolean(d)).map(toRef);
}

/** Title/slug search for game pickers (collections, homepage, analytics filters). */
export async function searchGameRefs(ctx: AdminActor, q: string, limit = 20): Promise<GameRefDTO[]> {
  assertCanAny(ctx, ["games.read", "taxonomy.write", "content.write", "analytics.read"]);
  const term = q.trim().slice(0, 80);
  const filter = term ? { $or: [{ title: { $regex: escapeRegex(term), $options: "i" } }, { slug: { $regex: escapeRegex(term.toLowerCase()) } }] } : {};
  const docs = await (await cols.games())
    .find(filter, { projection: REF_PROJECTION, maxTimeMS: queryTimeout() })
    .sort({ title: 1 })
    .limit(Math.min(50, Math.max(1, limit)))
    .toArray();
  return docs.map(toRef);
}

export async function gameTitleMap(ids: ObjectId[]): Promise<Map<string, { id: string; title: string; slug: string }>> {
  const uniq = [...new Map(ids.map((i) => [i.toHexString(), i])).values()].slice(0, 500);
  if (uniq.length === 0) return new Map();
  const docs = await (await cols.games()).find({ _id: { $in: uniq } }, { projection: { title: 1, slug: 1 }, maxTimeMS: queryTimeout() }).limit(500).toArray();
  return new Map(docs.map((d) => [d._id.toHexString(), { id: d._id.toHexString(), title: d.title, slug: d.slug }]));
}
