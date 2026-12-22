import "server-only";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { getSiteSettings } from "@/server/services/settings";
import type { SeoOverviewDTO } from "./dto";
import { assertCan, auditAdmin, notFound, oid, type AdminActor } from "./context";
import { seoDefaultsSchema, seoEntityNoindexSchema } from "./schemas";
import { writeSettingsValue } from "./settings";

type Entry = SeoOverviewDTO["noindex"][number];

export async function seoOverview(ctx: AdminActor): Promise<SeoOverviewDTO> {
  assertCan(ctx, "content.write");
  const s = await getSiteSettings();
  const opts = { maxTimeMS: queryTimeout() };
  const [games, categories, collections, pages] = await Promise.all([
    (await cols.games()).find({ $or: [{ "seo.noindex": true }, { status: "published", "seo.description": { $in: [null, ""] } }] }, { ...opts, projection: { title: 1, slug: 1, seo: 1, status: 1 } }).limit(200).toArray(),
    (await cols.categories()).find({}, { ...opts, projection: { name: 1, slug: 1, seo: 1 } }).limit(200).toArray(),
    (await cols.collections()).find({}, { ...opts, projection: { name: 1, slug: 1, seo: 1 } }).limit(200).toArray(),
    (await cols.staticPages()).find({}, { ...opts, projection: { title: 1, slug: 1, seo: 1 } }).limit(100).toArray(),
  ]);
  const noindex: Entry[] = [];
  const missing: Entry[] = [];
  const add = (type: Entry["type"], id: string, label: string, slug: string, seo: { noindex?: boolean; description?: string | null } | undefined, checkMissing: boolean) => {
    if (seo?.noindex) noindex.push({ type, id, label, slug });
    else if (checkMissing && !seo?.description) missing.push({ type, id, label, slug });
  };
  for (const g of games) add("game", g._id.toHexString(), g.title, g.slug, g.seo, g.status === "published");
  for (const c of categories) add("category", c._id.toHexString(), c.name, c.slug, c.seo, false);
  for (const c of collections) add("collection", c._id.toHexString(), c.name, c.slug, c.seo, false);
  for (const p of pages) add("page", p._id.toHexString(), p.title, p.slug, p.seo, false);
  return {
    defaults: {
      titleTemplate: s.defaultSeo.titleTemplate,
      description: s.defaultSeo.description,
      ogImage: s.defaultSeo.ogImage ?? null,
      googleSiteVerification: s.googleSiteVerification ?? null,
    },
    noindex,
    missingDescriptions: missing.slice(0, 100),
  };
}

export async function saveSeoDefaults(ctx: AdminActor, raw: unknown): Promise<SeoOverviewDTO["defaults"]> {
  assertCan(ctx, "content.write");
  const i = seoDefaultsSchema.parse(raw);
  const before = await getSiteSettings();
  await writeSettingsValue(ctx, {
    ...before,
    defaultSeo: { titleTemplate: i.titleTemplate, description: i.description, ogImage: i.ogImage },
    googleSiteVerification: i.googleSiteVerification,
  });
  await auditAdmin(ctx, "seo.defaults.update", { type: "settings", id: "site" }, {
    titleTemplate: i.titleTemplate,
    verificationSet: Boolean(i.googleSiteVerification),
  });
  return { titleTemplate: i.titleTemplate, description: i.description, ogImage: i.ogImage, googleSiteVerification: i.googleSiteVerification };
}

export async function setEntityNoindex(ctx: AdminActor, raw: unknown): Promise<void> {
  assertCan(ctx, "content.write");
  const i = seoEntityNoindexSchema.parse(raw);
  const _id = oid(i.id);
  const update = { $set: { "seo.noindex": i.noindex, updatedAt: new Date(), updatedBy: ctx.user._id } };
  const opts = { maxTimeMS: queryTimeout() };
  let matched = 0;
  if (i.type === "game") {
    // Games are owned by the games.* permissions too; content editors may still toggle indexing.
    matched = (await (await cols.games()).updateOne({ _id }, update, opts)).matchedCount;
  } else if (i.type === "category") matched = (await (await cols.categories()).updateOne({ _id }, update, opts)).matchedCount;
  else if (i.type === "collection") matched = (await (await cols.collections()).updateOne({ _id }, update, opts)).matchedCount;
  else matched = (await (await cols.staticPages()).updateOne({ _id }, update, opts)).matchedCount;
  if (!matched) throw notFound("Item");
  await auditAdmin(ctx, "seo.noindex", { type: i.type, id: _id }, { noindex: i.noindex });
}
