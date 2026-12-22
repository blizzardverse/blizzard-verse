import "server-only";
import { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import type { BannerDoc } from "@/server/models/types";
import type { BannerAdminDTO, OptionDTO } from "./dto";
import { assertCan, auditAdmin, auditChanges, iso, notFound, oid, type AdminActor } from "./context";
import { bannerInputSchema } from "./schemas";

function toDTO(b: BannerDoc): BannerAdminDTO {
  return {
    id: b._id.toHexString(),
    name: b.name,
    kind: b.kind,
    message: b.message,
    linkLabel: b.linkLabel ?? null,
    linkHref: b.linkHref ?? null,
    image: b.image ?? null,
    active: b.active,
    startsAt: iso(b.startsAt),
    endsAt: iso(b.endsAt),
    dismissible: b.dismissible,
    updatedAt: b.updatedAt.toISOString(),
  };
}

export async function listBannersAdmin(ctx: AdminActor): Promise<BannerAdminDTO[]> {
  assertCan(ctx, "content.write");
  const docs = await (await cols.banners()).find({}, { maxTimeMS: queryTimeout() }).sort({ updatedAt: -1 }).limit(100).toArray();
  return docs.map(toDTO);
}

export async function bannerOptions(ctx: AdminActor): Promise<OptionDTO[]> {
  assertCan(ctx, "content.write");
  const docs = await (await cols.banners()).find({}, { projection: { name: 1, kind: 1, active: 1 }, maxTimeMS: queryTimeout() }).sort({ name: 1 }).limit(100).toArray();
  return docs.map((d) => ({ id: d._id.toHexString(), label: `${d.name} (${d.kind}${d.active ? "" : ", inactive"})` }));
}

export async function createBanner(ctx: AdminActor, raw: unknown): Promise<BannerAdminDTO> {
  assertCan(ctx, "content.write");
  const i = bannerInputSchema.parse(raw);
  const now = new Date();
  const doc: BannerDoc = {
    _id: new ObjectId(),
    name: i.name,
    kind: i.kind,
    message: i.message,
    linkLabel: i.linkLabel,
    linkHref: i.linkHref,
    image: i.image,
    active: i.active,
    startsAt: i.startsAt ? new Date(i.startsAt) : null,
    endsAt: i.endsAt ? new Date(i.endsAt) : null,
    dismissible: i.dismissible,
    createdAt: now,
    updatedAt: now,
    createdBy: ctx.user._id,
    updatedBy: ctx.user._id,
  };
  await (await cols.banners()).insertOne(doc);
  await auditAdmin(ctx, "banner.create", { type: "banner", id: doc._id }, { name: doc.name, kind: doc.kind, active: doc.active });
  return toDTO(doc);
}

export async function updateBanner(ctx: AdminActor, id: string, raw: unknown): Promise<BannerAdminDTO> {
  assertCan(ctx, "content.write");
  const _id = oid(id);
  const i = bannerInputSchema.parse(raw);
  const c = await cols.banners();
  const before = await c.findOne({ _id }, { maxTimeMS: queryTimeout() });
  if (!before) throw notFound("Banner");
  const after = await c.findOneAndUpdate(
    { _id },
    {
      $set: {
        name: i.name,
        kind: i.kind,
        message: i.message,
        linkLabel: i.linkLabel,
        linkHref: i.linkHref,
        image: i.image,
        active: i.active,
        startsAt: i.startsAt ? new Date(i.startsAt) : null,
        endsAt: i.endsAt ? new Date(i.endsAt) : null,
        dismissible: i.dismissible,
        updatedAt: new Date(),
        updatedBy: ctx.user._id,
      },
    },
    { returnDocument: "after", maxTimeMS: queryTimeout() },
  );
  if (!after) throw notFound("Banner");
  await auditAdmin(ctx, "banner.update", { type: "banner", id: _id }, {
    name: after.name,
    active: after.active,
    changed: auditChanges({ ...before }, { ...after }, ["name", "kind", "message", "linkLabel", "linkHref", "image", "active", "startsAt", "endsAt", "dismissible"]),
  });
  return toDTO(after);
}

export async function deleteBanner(ctx: AdminActor, id: string): Promise<void> {
  assertCan(ctx, "content.write");
  const _id = oid(id);
  const c = await cols.banners();
  const doc = await c.findOne({ _id }, { projection: { name: 1 }, maxTimeMS: queryTimeout() });
  if (!doc) throw notFound("Banner");
  await c.deleteOne({ _id });
  await auditAdmin(ctx, "banner.delete", { type: "banner", id: _id }, { name: doc.name });
}
