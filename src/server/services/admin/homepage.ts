import "server-only";
import { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { ApiError } from "@/server/http/errors";
import type { HomepageConfigDoc, HomepageSection } from "@/server/models/types";
import type { HomepageConfigDTO, HomepageSectionInputDTO } from "./dto";
import { assertCan, auditAdmin, iso, notFound, oid, type AdminActor } from "./context";
import { homepageActionSchema, homepageDraftSchema, type HomepageSectionInput } from "./schemas";

function sectionToDTO(s: HomepageSection): HomepageSectionInputDTO {
  return {
    id: s.id,
    type: s.type,
    title: s.title,
    subtitle: s.subtitle ?? null,
    visible: s.visible,
    limit: s.limit,
    gameIds: (s.gameIds ?? []).map((g) => g.toHexString()),
    collectionId: s.collectionId?.toHexString() ?? null,
    bannerId: s.bannerId?.toHexString() ?? null,
    adPlacementKey: (s.adPlacementKey as HomepageSectionInputDTO["adPlacementKey"]) ?? null,
    ctaLabel: s.ctaLabel ?? null,
    ctaHref: s.ctaHref ?? null,
    display: s.display ?? "row",
  };
}

function toDTO(c: HomepageConfigDoc, emails: Map<string, string>): HomepageConfigDTO {
  return {
    id: c._id.toHexString(),
    version: c.version,
    status: c.status,
    sections: c.sections.map(sectionToDTO),
    publishAt: iso(c.publishAt),
    publishedAt: iso(c.publishedAt),
    note: c.note ?? null,
    createdAt: c.createdAt.toISOString(),
    createdByEmail: c.createdBy ? (emails.get(c.createdBy.toHexString()) ?? null) : null,
  };
}

/** Only fields relevant to the section type are stored. */
function toSection(s: HomepageSectionInput): HomepageSection {
  const usesGames = s.type === "hero" || s.type === "custom_games";
  const usesCta = s.type !== "banner" && s.type !== "ad" && s.type !== "popular_categories";
  return {
    id: s.id,
    type: s.type,
    title: s.title,
    subtitle: s.subtitle,
    visible: s.visible,
    limit: s.limit,
    gameIds: usesGames ? s.gameIds.map((g) => new ObjectId(g)) : [],
    collectionId: s.type === "collection" && s.collectionId ? new ObjectId(s.collectionId) : null,
    bannerId: s.type === "banner" && s.bannerId ? new ObjectId(s.bannerId) : null,
    adPlacementKey: s.type === "ad" ? s.adPlacementKey : null,
    ctaLabel: usesCta ? s.ctaLabel : null,
    ctaHref: usesCta ? s.ctaHref : null,
    display: s.display,
  };
}

async function assertReferences(sections: HomepageSection[]): Promise<void> {
  const fields: Record<string, string> = {};
  const gameIds = [...new Map(sections.flatMap((s) => s.gameIds ?? []).map((g) => [g.toHexString(), g])).values()];
  const collectionIds = sections.map((s) => s.collectionId).filter((x): x is ObjectId => Boolean(x));
  const bannerIds = sections.map((s) => s.bannerId).filter((x): x is ObjectId => Boolean(x));
  const opts = { projection: { _id: 1 }, maxTimeMS: queryTimeout() };
  const [games, collections, banners] = await Promise.all([
    gameIds.length ? (await cols.games()).find({ _id: { $in: gameIds } }, opts).limit(500).toArray() : [],
    collectionIds.length ? (await cols.collections()).find({ _id: { $in: collectionIds } }, opts).limit(100).toArray() : [],
    bannerIds.length ? (await cols.banners()).find({ _id: { $in: bannerIds } }, opts).limit(100).toArray() : [],
  ]);
  const has = (list: { _id: ObjectId }[], id: ObjectId) => list.some((d) => d._id.equals(id));
  sections.forEach((s, i) => {
    if ((s.gameIds ?? []).some((g) => !has(games, g))) fields[`sections.${i}.gameIds`] = "Some selected games no longer exist.";
    if (s.collectionId && !has(collections, s.collectionId)) fields[`sections.${i}.collectionId`] = "That collection no longer exists.";
    if (s.bannerId && !has(banners, s.bannerId)) fields[`sections.${i}.bannerId`] = "That banner no longer exists.";
  });
  if (Object.keys(fields).length) throw new ApiError("validation_failed", "Some sections reference missing items.", fields);
}

async function emailsFor(docs: HomepageConfigDoc[]): Promise<Map<string, string>> {
  const ids = docs.map((d) => d.createdBy).filter((x): x is ObjectId => Boolean(x));
  if (!ids.length) return new Map();
  const users = await (await cols.adminUsers()).find({ _id: { $in: ids } }, { projection: { email: 1 }, maxTimeMS: queryTimeout() }).limit(100).toArray();
  return new Map(users.map((u) => [u._id.toHexString(), u.email]));
}

export async function listHomepageVersions(ctx: AdminActor): Promise<HomepageConfigDTO[]> {
  assertCan(ctx, "content.write");
  const docs = await (await cols.homepageConfigs()).find({}, { maxTimeMS: queryTimeout() }).sort({ version: -1 }).limit(30).toArray();
  const emails = await emailsFor(docs);
  return docs.map((d) => toDTO(d, emails));
}

async function nextVersion(): Promise<number> {
  const last = await (await cols.homepageConfigs()).find({}, { projection: { version: 1 }, maxTimeMS: queryTimeout() }).sort({ version: -1 }).limit(1).next();
  return (last?.version ?? 0) + 1;
}

/**
 * Save the working draft. There is at most one draft at a time: an existing
 * draft is updated in place, otherwise a new version is created.
 */
export async function saveHomepageDraft(ctx: AdminActor, raw: unknown): Promise<HomepageConfigDTO> {
  assertCan(ctx, "content.write");
  const input = homepageDraftSchema.parse(raw);
  const sections = input.sections.map(toSection);
  await assertReferences(sections);
  const c = await cols.homepageConfigs();
  const existing = await c.find({ status: "draft" }, { maxTimeMS: queryTimeout() }).sort({ version: -1 }).limit(1).next();
  let doc: HomepageConfigDoc;
  if (existing) {
    const updated = await c.findOneAndUpdate(
      { _id: existing._id, status: "draft" },
      { $set: { sections, note: input.note, createdAt: new Date(), createdBy: ctx.user._id } },
      { returnDocument: "after", maxTimeMS: queryTimeout() },
    );
    if (!updated) throw new ApiError("conflict", "The draft changed while you were editing. Reload and try again.");
    doc = updated;
  } else {
    doc = { _id: new ObjectId(), version: await nextVersion(), status: "draft", sections, publishAt: null, publishedAt: null, note: input.note, createdAt: new Date(), createdBy: ctx.user._id };
    await c.insertOne(doc);
  }
  await auditAdmin(ctx, "homepage.draft.save", { type: "homepage", id: doc._id }, { version: doc.version, sections: sections.length });
  return toDTO(doc, new Map([[ctx.user._id.toHexString(), ctx.user.email]]));
}

async function publishDoc(ctx: AdminActor, target: HomepageConfigDoc): Promise<void> {
  const c = await cols.homepageConfigs();
  const now = new Date();
  await c.updateMany({ status: "published", _id: { $ne: target._id } }, { $set: { status: "superseded" } });
  await c.updateOne({ _id: target._id }, { $set: { status: "published", publishedAt: now, publishAt: null } });
}

export async function homepageAction(ctx: AdminActor, id: string, raw: unknown): Promise<HomepageConfigDTO> {
  assertCan(ctx, "content.write");
  const _id = oid(id);
  const { action, publishAt } = homepageActionSchema.parse(raw);
  const c = await cols.homepageConfigs();
  const doc = await c.findOne({ _id }, { maxTimeMS: queryTimeout() });
  if (!doc) throw notFound("Homepage version");

  let result: HomepageConfigDoc | null = null;
  if (action === "publish") {
    if (doc.status !== "draft" && doc.status !== "scheduled") throw new ApiError("conflict", "Only drafts or scheduled versions can be published. Use rollback for older versions.");
    await publishDoc(ctx, doc);
    result = await c.findOne({ _id });
  } else if (action === "schedule") {
    if (doc.status !== "draft" && doc.status !== "scheduled") throw new ApiError("conflict", "Only drafts can be scheduled.");
    // Only one pending schedule at a time.
    await c.updateMany({ status: "scheduled", _id: { $ne: _id } }, { $set: { status: "draft", publishAt: null } });
    result = await c.findOneAndUpdate({ _id }, { $set: { status: "scheduled", publishAt: new Date(publishAt ?? "") } }, { returnDocument: "after" });
  } else if (action === "cancel_schedule") {
    if (doc.status !== "scheduled") throw new ApiError("conflict", "This version isn't scheduled.");
    // Keep a single draft: if another draft exists, the cancelled schedule becomes superseded history.
    const otherDraft = await c.countDocuments({ status: "draft" }, { maxTimeMS: queryTimeout() });
    result = await c.findOneAndUpdate({ _id }, { $set: { status: otherDraft ? "superseded" : "draft", publishAt: null } }, { returnDocument: "after" });
  } else {
    // rollback: copy an older version into a new published version (history stays linear).
    if (doc.status === "published") throw new ApiError("conflict", "This version is already live.");
    const copy: HomepageConfigDoc = {
      _id: new ObjectId(),
      version: await nextVersion(),
      status: "draft",
      sections: doc.sections,
      publishAt: null,
      publishedAt: null,
      note: `Rollback to v${doc.version}`,
      createdAt: new Date(),
      createdBy: ctx.user._id,
    };
    await c.insertOne(copy);
    await publishDoc(ctx, copy);
    result = await c.findOne({ _id: copy._id });
  }
  if (!result) throw notFound("Homepage version");
  await auditAdmin(ctx, `homepage.${action}`, { type: "homepage", id: result._id }, {
    version: result.version,
    sourceVersion: doc.version,
    publishAt: result.publishAt ? result.publishAt.toISOString() : null,
  });
  return toDTO(result, await emailsFor([result]));
}
