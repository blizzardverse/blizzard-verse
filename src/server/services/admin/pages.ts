import "server-only";
import { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { ApiError } from "@/server/http/errors";
import type { StaticPageDoc } from "@/server/models/types";
import type { StaticPageAdminDTO } from "./dto";
import { assertCan, assertUniqueSlug, auditAdmin, auditChanges, isDuplicateKey, notFound, oid, seoToDTO, type AdminActor } from "./context";
import { pageInputSchema } from "./schemas";

/** Core legal/info pages linked from the footer; they can be unpublished but not deleted. */
export const PROTECTED_PAGE_SLUGS = ["about", "contact", "privacy-policy", "terms", "dmca"] as const;

function toDTO(p: StaticPageDoc): StaticPageAdminDTO {
  return { id: p._id.toHexString(), slug: p.slug, title: p.title, body: p.body, published: p.published, seo: seoToDTO(p.seo), updatedAt: p.updatedAt.toISOString() };
}

export async function listPagesAdmin(ctx: AdminActor): Promise<StaticPageAdminDTO[]> {
  assertCan(ctx, "content.write");
  const docs = await (await cols.staticPages()).find({}, { maxTimeMS: queryTimeout() }).sort({ slug: 1 }).limit(100).toArray();
  return docs.map(toDTO);
}

export async function createPage(ctx: AdminActor, raw: unknown): Promise<StaticPageAdminDTO> {
  assertCan(ctx, "content.write");
  const i = pageInputSchema.parse(raw);
  const c = await cols.staticPages();
  await assertUniqueSlug(c, i.slug);
  const now = new Date();
  const doc: StaticPageDoc = { _id: new ObjectId(), slug: i.slug, title: i.title, body: i.body, published: i.published, seo: i.seo, createdAt: now, updatedAt: now, createdBy: ctx.user._id, updatedBy: ctx.user._id };
  try {
    await c.insertOne(doc);
  } catch (e) {
    if (isDuplicateKey(e)) throw new ApiError("conflict", "That slug is already in use.", { slug: "That slug is already in use." });
    throw e;
  }
  await auditAdmin(ctx, "page.create", { type: "page", id: doc._id }, { slug: doc.slug, published: doc.published });
  return toDTO(doc);
}

export async function updatePage(ctx: AdminActor, id: string, raw: unknown): Promise<StaticPageAdminDTO> {
  assertCan(ctx, "content.write");
  const _id = oid(id);
  const i = pageInputSchema.parse(raw);
  const c = await cols.staticPages();
  const before = await c.findOne({ _id }, { maxTimeMS: queryTimeout() });
  if (!before) throw notFound("Page");
  if ((PROTECTED_PAGE_SLUGS as readonly string[]).includes(before.slug) && i.slug !== before.slug)
    throw new ApiError("validation_failed", "The slug of a core page can't change.", { slug: "The slug of a core page can't change." });
  await assertUniqueSlug(c, i.slug, _id);
  const after = await c.findOneAndUpdate(
    { _id },
    { $set: { slug: i.slug, title: i.title, body: i.body, published: i.published, seo: i.seo, updatedAt: new Date(), updatedBy: ctx.user._id } },
    { returnDocument: "after", maxTimeMS: queryTimeout() },
  );
  if (!after) throw notFound("Page");
  await auditAdmin(ctx, before.published !== after.published ? (after.published ? "page.publish" : "page.unpublish") : "page.update", { type: "page", id: _id }, {
    slug: after.slug,
    changed: auditChanges({ ...before }, { ...after }, ["slug", "title", "body", "published", "seo"]),
  });
  return toDTO(after);
}

export async function deletePage(ctx: AdminActor, id: string): Promise<void> {
  assertCan(ctx, "content.write");
  const _id = oid(id);
  const c = await cols.staticPages();
  const doc = await c.findOne({ _id }, { projection: { slug: 1 }, maxTimeMS: queryTimeout() });
  if (!doc) throw notFound("Page");
  if ((PROTECTED_PAGE_SLUGS as readonly string[]).includes(doc.slug)) throw new ApiError("conflict", "Core pages can be unpublished but not deleted.");
  await c.deleteOne({ _id });
  await auditAdmin(ctx, "page.delete", { type: "page", id: _id }, { slug: doc.slug });
}
