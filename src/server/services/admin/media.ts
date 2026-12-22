import "server-only";
import type { Filter } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { ApiError } from "@/server/http/errors";
import type { MediaAssetDoc } from "@/server/models/types";
import { uploadImage } from "@/server/services/media";
import { getSiteSettings } from "@/server/services/settings";
import { storage } from "@/server/storage";
import type { MediaAdminDTO, MediaUsageDTO, PageResult } from "./dto";
import { assertCan, assertCanAny, auditAdmin, escapeRegex, notFound, oid, pageResult, type AdminActor } from "./context";
import { mediaAltSchema, mediaListQuerySchema } from "./schemas";

export function toMediaDTO(m: MediaAssetDoc): MediaAdminDTO {
  return {
    id: m._id.toHexString(),
    url: m.url,
    alt: m.alt,
    contentType: m.contentType,
    bytes: m.bytes,
    width: m.width ?? null,
    height: m.height ?? null,
    createdAt: m.createdAt.toISOString(),
  };
}

/** Image uploads are used by game, taxonomy and content editors. */
const MEDIA_PERMS = ["content.write", "games.write", "taxonomy.write", "ads.write"] as const;

export async function listMedia(ctx: AdminActor, rawQuery: unknown): Promise<PageResult<MediaAdminDTO>> {
  assertCanAny(ctx, [...MEDIA_PERMS]);
  const q = mediaListQuerySchema.parse(rawQuery);
  const filter: Filter<MediaAssetDoc> = q.q ? { alt: { $regex: escapeRegex(q.q), $options: "i" } } : {};
  const c = await cols.media();
  const [docs, total] = await Promise.all([
    c.find(filter, { maxTimeMS: queryTimeout() }).sort({ createdAt: -1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).toArray(),
    c.countDocuments(filter, { maxTimeMS: queryTimeout() }),
  ]);
  return pageResult(docs.map(toMediaDTO), q.page, q.pageSize, total);
}

export async function uploadMedia(ctx: AdminActor, file: { bytes: Buffer; filename: string; declaredType: string }, rawAlt: unknown): Promise<MediaAdminDTO> {
  assertCanAny(ctx, [...MEDIA_PERMS]);
  const { alt } = mediaAltSchema.parse({ alt: rawAlt });
  const doc = await uploadImage(file, { alt, uploadedBy: ctx.user._id });
  await auditAdmin(ctx, "media.upload", { type: "media", id: doc._id }, { contentType: doc.contentType, bytes: doc.bytes, width: doc.width ?? null, height: doc.height ?? null });
  return toMediaDTO(doc);
}

export async function updateMediaAlt(ctx: AdminActor, id: string, raw: unknown): Promise<MediaAdminDTO> {
  assertCan(ctx, "content.write");
  const _id = oid(id);
  const { alt } = mediaAltSchema.parse(raw);
  const after = await (await cols.media()).findOneAndUpdate({ _id }, { $set: { alt } }, { returnDocument: "after", maxTimeMS: queryTimeout() });
  if (!after) throw notFound("Image");
  await auditAdmin(ctx, "media.alt.update", { type: "media", id: _id }, {});
  return toMediaDTO(after);
}

/** Where an image URL is referenced (blocks deletion while in use). */
export async function mediaUsage(ctx: AdminActor, id: string): Promise<MediaUsageDTO[]> {
  assertCanAny(ctx, [...MEDIA_PERMS]);
  const doc = await (await cols.media()).findOne({ _id: oid(id) }, { projection: { url: 1 }, maxTimeMS: queryTimeout() });
  if (!doc) throw notFound("Image");
  return usageOf(doc.url);
}

async function usageOf(url: string): Promise<MediaUsageDTO[]> {
  const opts = { maxTimeMS: queryTimeout() };
  const out: MediaUsageDTO[] = [];
  const [games, categories, collections, banners, pages, ads, settings] = await Promise.all([
    (await cols.games())
      .find({ $or: [{ "images.thumbnail": url }, { "images.banner": url }, { "images.icon": url }, { "seo.ogImage": url }] }, { ...opts, projection: { title: 1, images: 1, seo: 1 } })
      .limit(50)
      .toArray(),
    (await cols.categories()).find({ $or: [{ artwork: url }, { "seo.ogImage": url }] }, { ...opts, projection: { name: 1, artwork: 1 } }).limit(50).toArray(),
    (await cols.collections()).find({ $or: [{ artwork: url }, { "seo.ogImage": url }] }, { ...opts, projection: { name: 1, artwork: 1 } }).limit(50).toArray(),
    (await cols.banners()).find({ image: url }, { ...opts, projection: { name: 1 } }).limit(50).toArray(),
    (await cols.staticPages()).find({ $or: [{ "seo.ogImage": url }, { body: { $regex: escapeRegex(url) } }] }, { ...opts, projection: { title: 1 } }).limit(50).toArray(),
    (await cols.adPlacements()).find({ "house.imageUrl": url }, { ...opts, projection: { name: 1, key: 1 } }).limit(20).toArray(),
    getSiteSettings(),
  ]);
  for (const g of games) {
    const field = g.images.thumbnail === url ? "thumbnail" : g.images.banner === url ? "banner" : g.images.icon === url ? "icon" : "SEO image";
    out.push({ type: "game", id: g._id.toHexString(), label: g.title, field });
  }
  for (const c of categories) out.push({ type: "category", id: c._id.toHexString(), label: c.name, field: c.artwork === url ? "artwork" : "SEO image" });
  for (const c of collections) out.push({ type: "collection", id: c._id.toHexString(), label: c.name, field: c.artwork === url ? "artwork" : "SEO image" });
  for (const b of banners) out.push({ type: "banner", id: b._id.toHexString(), label: b.name, field: "image" });
  for (const p of pages) out.push({ type: "page", id: p._id.toHexString(), label: p.title, field: "content" });
  for (const a of ads) out.push({ type: "ad", id: a.key, label: a.name, field: "house ad image" });
  if (settings.defaultSeo.ogImage === url) out.push({ type: "settings", id: "site", label: "Default SEO", field: "OG image" });
  return out;
}

export async function deleteMedia(ctx: AdminActor, id: string): Promise<void> {
  assertCan(ctx, "content.write");
  const _id = oid(id);
  const c = await cols.media();
  const doc = await c.findOne({ _id }, { maxTimeMS: queryTimeout() });
  if (!doc) throw notFound("Image");
  const usage = await usageOf(doc.url);
  if (usage.length > 0) {
    const where = usage.slice(0, 3).map((u) => `${u.type} “${u.label}”`).join(", ");
    throw new ApiError("conflict", `This image is in use (${where}${usage.length > 3 ? ` and ${usage.length - 3} more` : ""}). Replace it there first.`);
  }
  await storage().delete(doc.key);
  await c.deleteOne({ _id });
  await auditAdmin(ctx, "media.delete", { type: "media", id: _id }, { contentType: doc.contentType, bytes: doc.bytes });
}
