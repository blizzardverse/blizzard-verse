import "server-only";
import { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { ApiError } from "@/server/http/errors";
import type { CategoryDoc } from "@/server/models/types";
import type { CategoryAdminDTO, OptionDTO } from "./dto";
import { assertCan, assertCanAny, assertUniqueSlug, auditAdmin, auditChanges, isDuplicateKey, notFound, oid, seoToDTO, type AdminActor } from "./context";
import { categoryDeleteSchema, categoryInputSchema, moveSchema } from "./schemas";
import { refreshSearchText } from "./search-text";

const MAX = 200;

function toDTO(c: CategoryDoc, gameCount: number): CategoryAdminDTO {
  return {
    id: c._id.toHexString(),
    slug: c.slug,
    name: c.name,
    description: c.description,
    icon: c.icon ?? null,
    artwork: c.artwork ?? null,
    order: c.order,
    visible: c.visible,
    seo: seoToDTO(c.seo),
    gameCount,
    updatedAt: c.updatedAt.toISOString(),
  };
}

async function gameCounts(field: "categoryId"): Promise<Map<string, number>> {
  const games = await cols.games();
  const rows = await games
    .aggregate<{ _id: ObjectId | null; n: number }>([{ $group: { _id: `$${field}`, n: { $sum: 1 } } }, { $limit: 1000 }], { maxTimeMS: queryTimeout() })
    .toArray();
  return new Map(rows.filter((r) => r._id).map((r) => [String(r._id), r.n]));
}

export async function listCategoriesAdmin(ctx: AdminActor): Promise<CategoryAdminDTO[]> {
  assertCan(ctx, "taxonomy.write");
  const c = await cols.categories();
  const [docs, counts] = await Promise.all([c.find({}, { maxTimeMS: queryTimeout() }).sort({ order: 1, name: 1 }).limit(MAX).toArray(), gameCounts("categoryId")]);
  return docs.map((d) => toDTO(d, counts.get(d._id.toHexString()) ?? 0));
}

/** Lightweight options for pickers (game form, filters). */
export async function categoryOptions(ctx: AdminActor): Promise<OptionDTO[]> {
  assertCanAny(ctx, ["games.read", "taxonomy.write", "content.write", "analytics.read"]);
  const c = await cols.categories();
  const docs = await c.find({}, { projection: { name: 1 }, maxTimeMS: queryTimeout() }).sort({ order: 1, name: 1 }).limit(MAX).toArray();
  return docs.map((d) => ({ id: d._id.toHexString(), label: d.name }));
}

export async function createCategory(ctx: AdminActor, raw: unknown): Promise<CategoryAdminDTO> {
  assertCan(ctx, "taxonomy.write");
  const input = categoryInputSchema.parse(raw);
  const c = await cols.categories();
  await assertUniqueSlug(c, input.slug);
  const last = await c.find({}, { projection: { order: 1 }, maxTimeMS: queryTimeout() }).sort({ order: -1 }).limit(1).next();
  const now = new Date();
  const doc: CategoryDoc = {
    _id: new ObjectId(),
    slug: input.slug,
    name: input.name,
    description: input.description,
    icon: input.icon,
    artwork: input.artwork,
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
  await auditAdmin(ctx, "category.create", { type: "category", id: doc._id }, { slug: doc.slug, name: doc.name });
  return toDTO(doc, 0);
}

export async function updateCategory(ctx: AdminActor, id: string, raw: unknown): Promise<CategoryAdminDTO> {
  assertCan(ctx, "taxonomy.write");
  const _id = oid(id);
  const input = categoryInputSchema.parse(raw);
  const c = await cols.categories();
  const before = await c.findOne({ _id }, { maxTimeMS: queryTimeout() });
  if (!before) throw notFound("Category");
  await assertUniqueSlug(c, input.slug, _id);
  let after: CategoryDoc | null;
  try {
    after = await c.findOneAndUpdate(
      { _id },
      {
        $set: {
          slug: input.slug,
          name: input.name,
          description: input.description,
          icon: input.icon,
          artwork: input.artwork,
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
  if (!after) throw notFound("Category");
  if (before.name !== after.name) {
    const ids = await (await cols.games()).find({ categoryId: _id }, { projection: { _id: 1 }, maxTimeMS: queryTimeout() }).limit(2000).toArray();
    await refreshSearchText(ids.map((g) => g._id));
  }
  await auditAdmin(ctx, "category.update", { type: "category", id: _id }, {
    slug: after.slug,
    changed: auditChanges({ ...before }, { ...after }, ["slug", "name", "description", "icon", "artwork", "visible", "seo"]),
  });
  const count = await (await cols.games()).countDocuments({ categoryId: _id }, { maxTimeMS: queryTimeout() });
  return toDTO(after, count);
}

export async function moveCategory(ctx: AdminActor, id: string, raw: unknown): Promise<void> {
  assertCan(ctx, "taxonomy.write");
  const _id = oid(id);
  const { direction } = moveSchema.parse(raw);
  const c = await cols.categories();
  const all = await c.find({}, { projection: { order: 1, name: 1 }, maxTimeMS: queryTimeout() }).sort({ order: 1, name: 1 }).limit(MAX).toArray();
  const idx = all.findIndex((d) => d._id.equals(_id));
  if (idx < 0) throw notFound("Category");
  const swapIdx = direction === "up" ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= all.length) return;
  // Normalize to dense ordering then swap, so ties never block movement.
  const ordered = all.map((d) => d._id);
  const a = ordered[idx];
  const b = ordered[swapIdx];
  if (!a || !b) return;
  ordered[idx] = b;
  ordered[swapIdx] = a;
  await c.bulkWrite(ordered.map((docId, i) => ({ updateOne: { filter: { _id: docId }, update: { $set: { order: i + 1 } } } })), { ordered: false });
  await auditAdmin(ctx, "category.reorder", { type: "category", id: _id }, { direction });
}

export async function deleteCategory(ctx: AdminActor, id: string, raw: unknown): Promise<{ reassigned: number }> {
  assertCan(ctx, "taxonomy.write");
  const _id = oid(id);
  const { reassignTo } = categoryDeleteSchema.parse(raw ?? {});
  const c = await cols.categories();
  const cat = await c.findOne({ _id }, { maxTimeMS: queryTimeout() });
  if (!cat) throw notFound("Category");
  const games = await cols.games();
  const inUse = await games.countDocuments({ categoryId: _id }, { maxTimeMS: queryTimeout() });
  let reassigned = 0;
  if (inUse > 0) {
    if (!reassignTo) {
      throw new ApiError("conflict", `This category is used by ${inUse} game(s). Choose a category to move them to.`, {
        reassignTo: "Choose a category to move the games to.",
      });
    }
    const target = oid(reassignTo);
    if (target.equals(_id)) throw new ApiError("validation_failed", "Choose a different category.", { reassignTo: "Choose a different category." });
    if (!(await c.findOne({ _id: target }, { projection: { _id: 1 }, maxTimeMS: queryTimeout() })))
      throw new ApiError("validation_failed", "Target category not found.", { reassignTo: "Target category not found." });
    const ids = await games.find({ categoryId: _id }, { projection: { _id: 1 }, maxTimeMS: queryTimeout() }).limit(5000).toArray();
    const res = await games.updateMany({ categoryId: _id }, { $set: { categoryId: target, updatedAt: new Date(), updatedBy: ctx.user._id } });
    reassigned = res.modifiedCount;
    await refreshSearchText(ids.map((g) => g._id));
  }
  await c.deleteOne({ _id });
  await auditAdmin(ctx, "category.delete", { type: "category", id: _id }, { slug: cat.slug, name: cat.name, reassigned, reassignTo: reassignTo ?? null });
  return { reassigned };
}
