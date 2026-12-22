import "server-only";
import { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { ApiError } from "@/server/http/errors";
import type { CollectionDoc } from "@/server/models/types";
import type { CollectionAdminDTO, OptionDTO } from "./dto";
import { assertCan, assertCanAny, assertUniqueSlug, auditAdmin, auditChanges, isDuplicateKey, notFound, oid, seoToDTO, type AdminActor } from "./context";
import { gameRefsByIds } from "./lookup";
import { collectionInputSchema, moveSchema } from "./schemas";

const MAX = 200;

async function toDTO(c: CollectionDoc): Promise<CollectionAdminDTO> {
  return {
    id: c._id.toHexString(),
    slug: c.slug,
    name: c.name,
    description: c.description,
    artwork: c.artwork ?? null,
    order: c.order,
    visible: c.visible,
    seo: seoToDTO(c.seo),
    games: await gameRefsByIds(c.gameIds),
    updatedAt: c.updatedAt.toISOString(),
  };
}

async function assertGamesExist(ids: string[]): Promise<ObjectId[]> {
  const oids = ids.map(oid);
  if (oids.length === 0) return [];
  const found = await (await cols.games()).countDocuments({ _id: { $in: oids } }, { maxTimeMS: queryTimeout() });
  if (found !== oids.length) throw new ApiError("validation_failed", "Some selected games no longer exist.", { gameIds: "Some selected games no longer exist." });
  return oids;
}

export async function listCollectionsAdmin(ctx: AdminActor): Promise<CollectionAdminDTO[]> {
  assertCan(ctx, "taxonomy.write");
  const docs = await (await cols.collections()).find({}, { maxTimeMS: queryTimeout() }).sort({ order: 1, name: 1 }).limit(MAX).toArray();
  return Promise.all(docs.map(toDTO));
}

export async function collectionOptions(ctx: AdminActor): Promise<OptionDTO[]> {
  assertCanAny(ctx, ["taxonomy.write", "content.write"]);
  const docs = await (await cols.collections()).find({}, { projection: { name: 1 }, maxTimeMS: queryTimeout() }).sort({ order: 1, name: 1 }).limit(MAX).toArray();
  return docs.map((d) => ({ id: d._id.toHexString(), label: d.name }));
}

export async function createCollection(ctx: AdminActor, raw: unknown): Promise<CollectionAdminDTO> {
  assertCan(ctx, "taxonomy.write");
  const input = collectionInputSchema.parse(raw);
  const c = await cols.collections();
  await assertUniqueSlug(c, input.slug);
  const gameIds = await assertGamesExist(input.gameIds);
  const last = await c.find({}, { projection: { order: 1 }, maxTimeMS: queryTimeout() }).sort({ order: -1 }).limit(1).next();
  const now = new Date();
  const doc: CollectionDoc = {
    _id: new ObjectId(),
    slug: input.slug,
    name: input.name,
    description: input.description,
    artwork: input.artwork,
    gameIds,
    order: (last?.order ?? 0) + 1,
    visible: input.visible,
    seo: input.seo,
    createdAt: now,
    updatedAt: now,
    createdBy: ctx.user._id,
    updatedBy: ctx.user._id,
  };
  try {
    await c.insertOne(doc);
  } catch (e) {
    if (isDuplicateKey(e)) throw new ApiError("conflict", "That slug is already in use.", { slug: "That slug is already in use." });
    throw e;
  }
  await auditAdmin(ctx, "collection.create", { type: "collection", id: doc._id }, { slug: doc.slug, games: gameIds.length });
  return toDTO(doc);
}

export async function updateCollection(ctx: AdminActor, id: string, raw: unknown): Promise<CollectionAdminDTO> {
  assertCan(ctx, "taxonomy.write");
  const _id = oid(id);
  const input = collectionInputSchema.parse(raw);
  const c = await cols.collections();
  const before = await c.findOne({ _id }, { maxTimeMS: queryTimeout() });
  if (!before) throw notFound("Collection");
  await assertUniqueSlug(c, input.slug, _id);
  const gameIds = await assertGamesExist(input.gameIds);
  let after: CollectionDoc | null;
  try {
    after = await c.findOneAndUpdate(
      { _id },
      {
        $set: {
          slug: input.slug,
          name: input.name,
          description: input.description,
          artwork: input.artwork,
          gameIds,
          visible: input.visible,
          seo: input.seo,
          updatedAt: new Date(),
          updatedBy: ctx.user._id,
        },
      },
      { returnDocument: "after", maxTimeMS: queryTimeout() },
    );
  } catch (e) {
    if (isDuplicateKey(e)) throw new ApiError("conflict", "That slug is already in use.", { slug: "That slug is already in use." });
    throw e;
  }
  if (!after) throw notFound("Collection");
  await auditAdmin(ctx, "collection.update", { type: "collection", id: _id }, {
    slug: after.slug,
    games: gameIds.length,
    changed: auditChanges({ ...before, gameIds: before.gameIds.map(String) }, { ...after, gameIds: after.gameIds.map(String) }, ["slug", "name", "description", "artwork", "gameIds", "visible", "seo"]),
  });
  return toDTO(after);
}

export async function moveCollection(ctx: AdminActor, id: string, raw: unknown): Promise<void> {
  assertCan(ctx, "taxonomy.write");
  const _id = oid(id);
  const { direction } = moveSchema.parse(raw);
  const c = await cols.collections();
  const all = await c.find({}, { projection: { order: 1 }, maxTimeMS: queryTimeout() }).sort({ order: 1, name: 1 }).limit(MAX).toArray();
  const idx = all.findIndex((d) => d._id.equals(_id));
  if (idx < 0) throw notFound("Collection");
  const swapIdx = direction === "up" ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= all.length) return;
  const ordered = all.map((d) => d._id);
  const a = ordered[idx];
  const b = ordered[swapIdx];
  if (!a || !b) return;
  ordered[idx] = b;
  ordered[swapIdx] = a;
  await c.bulkWrite(ordered.map((docId, i) => ({ updateOne: { filter: { _id: docId }, update: { $set: { order: i + 1 } } } })), { ordered: false });
  await auditAdmin(ctx, "collection.reorder", { type: "collection", id: _id }, { direction });
}

export async function deleteCollection(ctx: AdminActor, id: string): Promise<void> {
  assertCan(ctx, "taxonomy.write");
  const _id = oid(id);
  const c = await cols.collections();
  const doc = await c.findOne({ _id }, { projection: { slug: 1, name: 1 }, maxTimeMS: queryTimeout() });
  if (!doc) throw notFound("Collection");
  // Homepage sections that point at the collection are resolved as empty (skipped) publicly;
  // warn editors via audit meta rather than silently editing published configs.
  const refs = await (await cols.homepageConfigs()).countDocuments({ status: { $in: ["draft", "published", "scheduled"] }, "sections.collectionId": _id }, { maxTimeMS: queryTimeout() });
  await c.deleteOne({ _id });
  await auditAdmin(ctx, "collection.delete", { type: "collection", id: _id }, { slug: doc.slug, homepageRefs: refs });
}
