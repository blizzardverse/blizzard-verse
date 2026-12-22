import "server-only";
import { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { ApiError } from "@/server/http/errors";
import type { TagDoc } from "@/server/models/types";
import type { OptionDTO, TagAdminDTO } from "./dto";
import { assertCan, assertCanAny, assertUniqueSlug, auditAdmin, isDuplicateKey, notFound, oid, type AdminActor } from "./context";
import { tagInputSchema } from "./schemas";
import { refreshSearchText } from "./search-text";

const MAX = 500;

function toDTO(t: TagDoc, gameCount: number): TagAdminDTO {
  return { id: t._id.toHexString(), slug: t.slug, name: t.name, visible: t.visible, gameCount, updatedAt: t.updatedAt.toISOString() };
}

async function counts(): Promise<Map<string, number>> {
  const rows = await (await cols.games())
    .aggregate<{ _id: ObjectId; n: number }>([{ $unwind: "$tagIds" }, { $group: { _id: "$tagIds", n: { $sum: 1 } } }, { $limit: 2000 }], { maxTimeMS: queryTimeout() })
    .toArray();
  return new Map(rows.map((r) => [r._id.toHexString(), r.n]));
}

export async function listTagsAdmin(ctx: AdminActor): Promise<TagAdminDTO[]> {
  assertCan(ctx, "taxonomy.write");
  const [docs, n] = await Promise.all([(await cols.tags()).find({}, { maxTimeMS: queryTimeout() }).sort({ name: 1 }).limit(MAX).toArray(), counts()]);
  return docs.map((d) => toDTO(d, n.get(d._id.toHexString()) ?? 0));
}

export async function tagOptions(ctx: AdminActor): Promise<OptionDTO[]> {
  assertCanAny(ctx, ["games.read", "taxonomy.write"]);
  const docs = await (await cols.tags()).find({}, { projection: { name: 1 }, maxTimeMS: queryTimeout() }).sort({ name: 1 }).limit(MAX).toArray();
  return docs.map((d) => ({ id: d._id.toHexString(), label: d.name }));
}

export async function createTag(ctx: AdminActor, raw: unknown): Promise<TagAdminDTO> {
  assertCan(ctx, "taxonomy.write");
  const input = tagInputSchema.parse(raw);
  const c = await cols.tags();
  await assertUniqueSlug(c, input.slug);
  const now = new Date();
  const doc: TagDoc = { _id: new ObjectId(), slug: input.slug, name: input.name, visible: input.visible, createdAt: now, updatedAt: now, createdBy: ctx.user._id, updatedBy: ctx.user._id };
  try {
    await c.insertOne(doc);
  } catch (e) {
    if (isDuplicateKey(e)) throw new ApiError("conflict", "That slug is already in use.", { slug: "That slug is already in use." });
    throw e;
  }
  await auditAdmin(ctx, "tag.create", { type: "tag", id: doc._id }, { slug: doc.slug, name: doc.name });
  return toDTO(doc, 0);
}

export async function updateTag(ctx: AdminActor, id: string, raw: unknown): Promise<TagAdminDTO> {
  assertCan(ctx, "taxonomy.write");
  const _id = oid(id);
  const input = tagInputSchema.parse(raw);
  const c = await cols.tags();
  const before = await c.findOne({ _id }, { maxTimeMS: queryTimeout() });
  if (!before) throw notFound("Tag");
  await assertUniqueSlug(c, input.slug, _id);
  let after: TagDoc | null;
  try {
    after = await c.findOneAndUpdate(
      { _id },
      { $set: { slug: input.slug, name: input.name, visible: input.visible, updatedAt: new Date(), updatedBy: ctx.user._id } },
      { returnDocument: "after", maxTimeMS: queryTimeout() },
    );
  } catch (e) {
    if (isDuplicateKey(e)) throw new ApiError("conflict", "That slug is already in use.", { slug: "That slug is already in use." });
    throw e;
  }
  if (!after) throw notFound("Tag");
  const games = await cols.games();
  if (before.name !== after.name) {
    const ids = await games.find({ tagIds: _id }, { projection: { _id: 1 }, maxTimeMS: queryTimeout() }).limit(5000).toArray();
    await refreshSearchText(ids.map((g) => g._id));
  }
  await auditAdmin(ctx, "tag.update", { type: "tag", id: _id }, { slug: after.slug, name: after.name, renamed: before.name !== after.name, visible: after.visible });
  return toDTO(after, await games.countDocuments({ tagIds: _id }, { maxTimeMS: queryTimeout() }));
}

/** Deleting a tag pulls it from every game that uses it. */
export async function deleteTag(ctx: AdminActor, id: string): Promise<{ removedFrom: number }> {
  assertCan(ctx, "taxonomy.write");
  const _id = oid(id);
  const c = await cols.tags();
  const tag = await c.findOne({ _id }, { maxTimeMS: queryTimeout() });
  if (!tag) throw notFound("Tag");
  const games = await cols.games();
  const ids = await games.find({ tagIds: _id }, { projection: { _id: 1 }, maxTimeMS: queryTimeout() }).limit(5000).toArray();
  const res = await games.updateMany({ tagIds: _id }, { $pull: { tagIds: _id }, $set: { updatedAt: new Date(), updatedBy: ctx.user._id } });
  await c.deleteOne({ _id });
  await refreshSearchText(ids.map((g) => g._id));
  await auditAdmin(ctx, "tag.delete", { type: "tag", id: _id }, { slug: tag.slug, name: tag.name, removedFrom: res.modifiedCount });
  return { removedFrom: res.modifiedCount };
}
