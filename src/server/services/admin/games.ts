import "server-only";
import { gameBySlug } from "@/content/catalog";
import { ObjectId, type Filter, type Sort } from "mongodb";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import { ApiError } from "@/server/http/errors";
import type { GameDoc, GamePackageDoc, Permission } from "@/server/models/types";
import { canEditGame } from "@/server/security/jit";
import { assertAllowedEmbedUrl, safeServerFetch, UnsafeUrlError } from "@/server/security/url-safety";
import { launchFor } from "@/server/services/games/mappers";
import { deletePackage, processGameZip } from "@/server/services/packages";
import { getSiteSettings } from "@/server/services/settings";
import type { LaunchDTO } from "@/types/dto";
import { deleteConfirmPhrase } from "./constants";
import type { GameEditDTO, GameRowDTO, PackageDTO, PageResult } from "./dto";
import { assertCan, assertCanAny, assertCanEditGame, auditAdmin, auditChanges, escapeRegex, iso, isDuplicateKey, notFound, oid, pageResult, seoToDTO, type AdminActor } from "./context";
import {
  activatePackageSchema,
  checkUrlSchema,
  gameDeleteSchema,
  gameEditSchema,
  gameListQuerySchema,
  gameStatusActionSchema,
  slugCheckQuerySchema,
  type GameEditInput,
} from "./schemas";
import { buildSearchText } from "./search-text";

const SORTS: Record<string, Sort> = {
  updated: { updatedAt: -1 },
  created: { createdAt: -1 },
  title: { title: 1 },
  plays: { "stats.plays": -1 },
  priority: { editorialPriority: -1, updatedAt: -1 },
};

const WRITE_ANY: Permission[] = ["games.write", "games.write_own"];

function toRow(g: GameDoc, categories: Map<string, string>, ctx: AdminActor): GameRowDTO {
  const cid = g.categoryId?.toHexString() ?? null;
  return {
    id: g._id.toHexString(),
    title: g.title,
    slug: g.slug,
    status: g.status,
    category: cid ? { id: cid, label: categories.get(cid) ?? "(deleted)" } : null,
    sourceType: g.source.type,
    plays: g.stats?.plays ?? 0,
    rating: g.stats && g.stats.ratingCount > 0 ? { average: g.stats.ratingSum / g.stats.ratingCount, count: g.stats.ratingCount } : null,
    flags: g.flags,
    editorialPriority: g.editorialPriority,
    thumbnail: g.images?.thumbnail ?? null,
    publishAt: iso(g.publishAt),
    updatedAt: g.updatedAt.toISOString(),
    canEdit: canEditGame(ctx, g),
  };
}

function toEdit(g: GameDoc, ctx: AdminActor): GameEditDTO {
  const count = g.stats?.ratingCount ?? 0;
  return {
    id: g._id.toHexString(),
    canEdit: canEditGame(ctx, g),
    slug: g.slug,
    title: g.title,
    shortDescription: g.shortDescription,
    description: g.description,
    instructions: g.instructions,
    controls: g.controls.map((c) => ({ input: c.input, action: c.action })),
    categoryId: g.categoryId?.toHexString() ?? null,
    tagIds: g.tagIds.map((t) => t.toHexString()),
    devices: g.devices,
    orientation: g.orientation,
    aspectRatio: g.aspectRatio,
    minViewport: g.minViewport,
    capabilities: g.capabilities,
    scoring: g.scoring,
    achievements: g.achievements.map((a) => ({ id: a.id, name: a.name, description: a.description })),
    source: { type: g.source.type, packageId: g.source.packageId?.toHexString() ?? null, url: g.source.url ?? null },
    images: { thumbnail: g.images.thumbnail ?? null, banner: g.images.banner ?? null, icon: g.images.icon ?? null },
    flags: g.flags,
    editorialPriority: g.editorialPriority,
    status: g.status,
    publishAt: iso(g.publishAt),
    publishedAt: iso(g.publishedAt),
    seo: seoToDTO(g.seo),
    stats: { plays: g.stats?.plays ?? 0, ratingCount: count, ratingAverage: count ? (g.stats.ratingSum / count) : null, favorites: g.stats?.favorites ?? 0 },
    createdAt: g.createdAt.toISOString(),
    updatedAt: g.updatedAt.toISOString(),
  };
}

export function toPackageDTO(p: GamePackageDoc, activeId: ObjectId | null | undefined): PackageDTO {
  return {
    id: p._id.toHexString(),
    version: p.version,
    status: p.status,
    scan: { status: p.scan.status, engine: p.scan.engine ?? null, detail: p.scan.detail ?? null },
    errors: p.errors,
    entry: p.entry,
    fileCount: p.fileCount,
    totalBytes: p.totalBytes,
    zipBytes: p.zipBytes,
    sha256: p.sha256,
    createdAt: p.createdAt.toISOString(),
    active: Boolean(activeId && activeId.equals(p._id)),
  };
}

async function categoryNames(): Promise<Map<string, string>> {
  const docs = await (await cols.categories()).find({}, { projection: { name: 1 }, maxTimeMS: queryTimeout() }).limit(500).toArray();
  return new Map(docs.map((c) => [c._id.toHexString(), c.name]));
}

export async function listGamesAdmin(ctx: AdminActor, rawQuery: unknown): Promise<PageResult<GameRowDTO>> {
  assertCan(ctx, "games.read");
  const q = gameListQuerySchema.parse(rawQuery);
  const filter: Filter<GameDoc> = {};
  if (q.status) filter.status = q.status;
  if (q.category) filter.categoryId = oid(q.category);
  if (q.q) {
    const rx = escapeRegex(q.q);
    filter.$or = [{ title: { $regex: rx, $options: "i" } }, { slug: { $regex: escapeRegex(q.q.toLowerCase()) } }];
  }
  const c = await cols.games();
  const [docs, total, cats] = await Promise.all([
    c.find(filter, { maxTimeMS: queryTimeout(), projection: { description: 0, instructions: 0, searchText: 0 } }).sort(SORTS[q.sort] ?? { updatedAt: -1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).toArray(),
    c.countDocuments(filter, { maxTimeMS: queryTimeout() }),
    categoryNames(),
  ]);
  return pageResult(docs.map((d) => toRow(d, cats, ctx)), q.page, q.pageSize, total);
}

export async function getGameForEdit(ctx: AdminActor, id: string): Promise<GameEditDTO | null> {
  assertCan(ctx, "games.read");
  const g = await (await cols.games()).findOne({ _id: oid(id) }, { maxTimeMS: queryTimeout() });
  return g ? toEdit(g, ctx) : null;
}

export async function gameStatusCounts(ctx: AdminActor): Promise<Record<string, number>> {
  assertCan(ctx, "games.read");
  const rows = await (await cols.games()).aggregate<{ _id: string; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }], { maxTimeMS: queryTimeout() }).toArray();
  return Object.fromEntries(rows.map((r) => [r._id, r.n]));
}

/** Validates refs (category, tags) and the embed URL; returns derived values. */
async function resolveInput(i: GameEditInput): Promise<{ categoryId: ObjectId | null; tagIds: ObjectId[]; searchText: string; url: string | null }> {
  const fields: Record<string, string> = {};
  let categoryName: string | null = null;
  let categoryId: ObjectId | null = null;
  if (i.categoryId) {
    categoryId = oid(i.categoryId);
    const cat = await (await cols.categories()).findOne({ _id: categoryId }, { projection: { name: 1 }, maxTimeMS: queryTimeout() });
    if (!cat) fields.categoryId = "That category no longer exists.";
    else categoryName = cat.name;
  }
  const tagIds = i.tagIds.map(oid);
  const tags = tagIds.length ? await (await cols.tags()).find({ _id: { $in: tagIds } }, { projection: { name: 1 }, maxTimeMS: queryTimeout() }).limit(50).toArray() : [];
  if (tags.length !== tagIds.length) fields.tagIds = "Some selected tags no longer exist.";
  let url: string | null = null;
  if ((i.source.type === "embed" || i.source.type === "hosted") && i.source.url) {
    const s = await getSiteSettings();
    try {
      url = assertAllowedEmbedUrl(i.source.url, s.embedAllowlist).toString();
    } catch (e) {
      fields["source.url"] = e instanceof UnsafeUrlError ? `${e.message}${s.embedAllowlist.length ? "" : " The allowlist is empty — add hostnames in Settings."}` : "Invalid URL.";
    }
  }
  if (Object.keys(fields).length) throw new ApiError("validation_failed", "Some fields are invalid.", fields);
  const byId = new Map(tags.map((t) => [t._id.toHexString(), t.name]));
  const searchText = buildSearchText(i.title, tagIds.map((t) => byId.get(t.toHexString()) ?? ""), categoryName);
  return { categoryId, tagIds, searchText, url };
}

function editableFields(i: GameEditInput, r: Awaited<ReturnType<typeof resolveInput>>) {
  return {
    slug: i.slug,
    title: i.title,
    shortDescription: i.shortDescription,
    description: i.description,
    instructions: i.instructions,
    controls: i.controls,
    categoryId: r.categoryId,
    tagIds: r.tagIds,
    devices: i.devices,
    orientation: i.orientation,
    aspectRatio: i.aspectRatio,
    minViewport: i.minViewport,
    capabilities: i.capabilities,
    scoring: i.scoring,
    achievements: i.achievements,
    images: i.images,
    flags: i.flags,
    editorialPriority: i.editorialPriority,
    seo: i.seo,
    searchText: r.searchText,
  };
}

async function assertSlugFree(slug: string, excludeId?: ObjectId): Promise<void> {
  const f: Filter<GameDoc> = excludeId ? { slug, _id: { $ne: excludeId } } : { slug };
  if (await (await cols.games()).findOne(f, { projection: { _id: 1 }, maxTimeMS: queryTimeout() }))
    throw new ApiError("conflict", "That slug is already in use.", { slug: "That slug is already in use." });
}

export async function createGame(ctx: AdminActor, raw: unknown): Promise<GameEditDTO> {
  assertCanAny(ctx, WRITE_ANY);
  const i = gameEditSchema.parse(raw);
  if (i.source.type === "built-in") throw new ApiError("validation_failed", "Some fields are invalid.", { "source.type": "Built-in games are added in the code, not here." });
  await assertSlugFree(i.slug);
  const r = await resolveInput(i);
  const now = new Date();
  const doc: GameDoc = {
    _id: new ObjectId(),
    ...editableFields(i, r),
    source: { type: i.source.type, packageId: null, url: i.source.type === "package" ? null : r.url },
    status: "draft",
    publishAt: null,
    publishedAt: null,
    stats: { plays: 0, ratingSum: 0, ratingCount: 0, favorites: 0 },
    createdAt: now,
    updatedAt: now,
    createdBy: ctx.user._id,
    updatedBy: ctx.user._id,
  };
  try {
    await (await cols.games()).insertOne(doc);
  } catch (e) {
    if (isDuplicateKey(e)) throw new ApiError("conflict", "That slug is already in use.", { slug: "That slug is already in use." });
    throw e;
  }
  await auditAdmin(ctx, "game.create", { type: "game", id: doc._id }, { slug: doc.slug, title: doc.title, sourceType: doc.source.type });
  return toEdit(doc, ctx);
}

export async function updateGame(ctx: AdminActor, id: string, raw: unknown): Promise<GameEditDTO> {
  assertCanAny(ctx, WRITE_ANY);
  const _id = oid(id);
  const i = gameEditSchema.parse(raw);
  const c = await cols.games();
  const before = await c.findOne({ _id }, { maxTimeMS: queryTimeout() });
  if (!before) throw notFound("Game");
  assertCanEditGame(ctx, before);
  // A built-in game keeps its address and its source: both belong to the code.
  const own = before.source.type === "built-in";
  if (own !== (i.source.type === "built-in")) throw new ApiError("validation_failed", "Some fields are invalid.", { "source.type": own ? "This game ships with the site, so its source can't be changed." : "Only games that ship with the site can be built-in." });
  if (own && i.slug !== before.slug) throw new ApiError("validation_failed", "Some fields are invalid.", { slug: "This game ships with the site, so its address can't be changed." });
  await assertSlugFree(i.slug, _id);
  const r = await resolveInput(i);
  const source = own ? before.source : i.source.type === "package" ? { type: "package" as const, packageId: before.source.packageId ?? null, url: null } : { type: i.source.type, packageId: before.source.packageId ?? null, url: r.url };
  let after: GameDoc | null;
  try {
    after = await c.findOneAndUpdate(
      { _id },
      { $set: { ...editableFields(i, r), source, updatedAt: new Date(), updatedBy: ctx.user._id } },
      { returnDocument: "after", maxTimeMS: queryTimeout() },
    );
  } catch (e) {
    if (isDuplicateKey(e)) throw new ApiError("conflict", "That slug is already in use.", { slug: "That slug is already in use." });
    throw e;
  }
  if (!after) throw notFound("Game");
  await auditAdmin(ctx, "game.update", { type: "game", id: _id }, {
    slug: after.slug,
    changed: auditChanges({ ...before }, { ...after }, [
      "slug", "title", "shortDescription", "description", "instructions", "controls", "categoryId", "tagIds", "devices", "orientation",
      "aspectRatio", "minViewport", "capabilities", "scoring", "achievements", "source", "images", "flags", "editorialPriority", "seo",
    ]),
  });
  return toEdit(after, ctx);
}

async function isLaunchable(g: GameDoc): Promise<string | null> {
  if (g.source.type === "package") {
    if (!g.source.packageId) return "Upload and activate a game package first.";
    const pkg = await (await cols.gamePackages()).findOne({ _id: g.source.packageId }, { projection: { status: 1 }, maxTimeMS: queryTimeout() });
    if (!pkg || pkg.status !== "ready") return "The active package isn't ready.";
    return null;
  }
  if (g.source.type === "built-in") return gameBySlug(g.slug) ? null : "This game is no longer part of the site.";
  if (!g.source.url) return "Add an embed URL first.";
  try {
    assertAllowedEmbedUrl(g.source.url, (await getSiteSettings()).embedAllowlist);
  } catch (e) {
    return e instanceof Error ? e.message : "The embed URL is not allowed.";
  }
  return null;
}

export async function changeGameStatus(ctx: AdminActor, id: string, raw: unknown): Promise<GameEditDTO> {
  assertCan(ctx, "games.publish");
  const _id = oid(id);
  const { action, publishAt } = gameStatusActionSchema.parse(raw);
  const c = await cols.games();
  const g = await c.findOne({ _id }, { maxTimeMS: queryTimeout() });
  if (!g) throw notFound("Game");
  if (action === "publish" || action === "schedule") {
    const problem = await isLaunchable(g);
    if (problem) throw new ApiError("conflict", `Can't ${action} yet: ${problem}`);
    if (!g.images.thumbnail) throw new ApiError("conflict", `Can't ${action} yet: add a thumbnail image.`);
  }
  const now = new Date();
  const set: Partial<GameDoc> = { updatedAt: now, updatedBy: ctx.user._id };
  switch (action) {
    case "publish":
      Object.assign(set, { status: "published", publishAt: null, publishedAt: g.publishedAt ?? now });
      break;
    case "schedule":
      Object.assign(set, { status: "scheduled", publishAt: new Date(publishAt ?? "") });
      break;
    case "unpublish":
      Object.assign(set, { status: "unpublished", publishAt: null });
      break;
    case "archive":
      Object.assign(set, { status: "archived", publishAt: null });
      break;
    case "draft":
      Object.assign(set, { status: "draft", publishAt: null });
      break;
  }
  const after = await c.findOneAndUpdate({ _id }, { $set: set }, { returnDocument: "after", maxTimeMS: queryTimeout() });
  if (!after) throw notFound("Game");
  await auditAdmin(ctx, `game.${action}`, { type: "game", id: _id }, { slug: g.slug, from: g.status, to: after.status, publishAt: iso(after.publishAt) });
  return toEdit(after, ctx);
}

export async function duplicateGame(ctx: AdminActor, id: string): Promise<GameEditDTO> {
  assertCanAny(ctx, WRITE_ANY);
  const _id = oid(id);
  const c = await cols.games();
  const g = await c.findOne({ _id }, { maxTimeMS: queryTimeout() });
  if (!g) throw notFound("Game");
  assertCanEditGame(ctx, g);
  let slug = `${g.slug}-copy`.slice(0, 80).replace(/-+$/, "");
  for (let n = 2; await c.findOne({ slug }, { projection: { _id: 1 }, maxTimeMS: queryTimeout() }); n++) {
    if (n > 50) throw new ApiError("conflict", "Couldn't find a free slug for the copy.");
    slug = `${g.slug.slice(0, 70)}-copy-${n}`;
  }
  const now = new Date();
  const copy: GameDoc = {
    ...g,
    _id: new ObjectId(),
    slug,
    title: `${g.title} (copy)`.slice(0, 80),
    // The package belongs to the original game; the copy starts without one.
    source: { type: g.source.type === "built-in" ? "package" : g.source.type, packageId: null, url: g.source.url ?? null },
    flags: { featured: false, trending: false, popular: false, editorsPick: false },
    status: "draft",
    publishAt: null,
    publishedAt: null,
    stats: { plays: 0, ratingSum: 0, ratingCount: 0, favorites: 0 },
    seo: { ...g.seo, canonicalUrl: null },
    createdAt: now,
    updatedAt: now,
    createdBy: ctx.user._id,
    updatedBy: ctx.user._id,
  };
  await c.insertOne(copy);
  await auditAdmin(ctx, "game.duplicate", { type: "game", id: copy._id }, { sourceId: g._id.toHexString(), slug: copy.slug });
  return toEdit(copy, ctx);
}

export async function deleteGame(ctx: AdminActor, id: string, raw: unknown): Promise<void> {
  assertCan(ctx, "games.delete");
  const _id = oid(id);
  const { confirm } = gameDeleteSchema.parse(raw);
  const c = await cols.games();
  const g = await c.findOne({ _id }, { projection: { slug: 1, title: 1, status: 1 }, maxTimeMS: queryTimeout() });
  if (!g) throw notFound("Game");
  if (confirm.trim() !== deleteConfirmPhrase(g.slug)) throw new ApiError("validation_failed", "Confirmation text doesn't match.", { confirm: `Type “${deleteConfirmPhrase(g.slug)}” to confirm.` });
  await c.deleteOne({ _id });
  const pkgs = await (await cols.gamePackages()).find({ gameId: _id }, { projection: { _id: 1 }, maxTimeMS: queryTimeout() }).limit(500).toArray();
  let files = 0;
  for (const p of pkgs) files += await deletePackage(p._id);
  const [collections, reviews, reports, scores, achievements] = await Promise.all([
    (await cols.collections()).updateMany({ gameIds: _id }, { $pull: { gameIds: _id } }),
    (await cols.reviews()).deleteMany({ gameId: _id }),
    (await cols.reports()).deleteMany({ gameId: _id }),
    (await cols.leaderboard()).deleteMany({ gameId: _id }),
    (await cols.achievements()).deleteMany({ gameId: _id }),
  ]);
  await auditAdmin(ctx, "game.delete", { type: "game", id: _id }, {
    slug: g.slug,
    title: g.title,
    status: g.status,
    packages: pkgs.length,
    files,
    collections: collections.modifiedCount,
    reviews: reviews.deletedCount,
    reports: reports.deletedCount,
    scores: scores.deletedCount,
    achievements: achievements.deletedCount,
  });
}

/** Server-side reachability check of an embed URL (SSRF-safe fetch, allowlist enforced on every hop). */
export async function checkGameUrl(ctx: AdminActor, raw: unknown): Promise<{ ok: boolean; status: number | null; contentType: string | null; finalUrl: string | null; message: string }> {
  assertCanAny(ctx, WRITE_ANY);
  const { url } = checkUrlSchema.parse(raw);
  const allowlist = (await getSiteSettings()).embedAllowlist;
  try {
    const res = await safeServerFetch(url, { allowlist, method: "GET", timeoutMs: 6000, maxBytes: 512 * 1024 });
    const ok = res.status >= 200 && res.status < 300;
    const html = res.contentType.includes("text/html");
    return {
      ok: ok && html,
      status: res.status,
      contentType: res.contentType || null,
      finalUrl: res.finalUrl,
      message: !ok ? `The server answered HTTP ${res.status}.` : html ? "Reachable and serves an HTML page." : `Reachable, but it serves ${res.contentType || "an unknown type"} rather than HTML.`,
    };
  } catch (e) {
    const message = e instanceof UnsafeUrlError ? e.message : e instanceof Error && e.name === "AbortError" ? "Timed out after 6 seconds." : "Couldn't connect to that URL.";
    return { ok: false, status: null, contentType: null, finalUrl: null, message };
  }
}

export async function listGamePackages(ctx: AdminActor, id: string): Promise<PackageDTO[]> {
  assertCanAny(ctx, ["games.read", "uploads.write"]);
  const _id = oid(id);
  const g = await (await cols.games()).findOne({ _id }, { projection: { source: 1 }, maxTimeMS: queryTimeout() });
  if (!g) throw notFound("Game");
  const docs = await (await cols.gamePackages()).find({ gameId: _id }, { projection: { manifest: 0 }, maxTimeMS: queryTimeout() }).sort({ createdAt: -1 }).limit(30).toArray();
  return docs.map((p) => toPackageDTO(p, g.source.packageId));
}

export async function getPackage(ctx: AdminActor, id: string): Promise<PackageDTO> {
  assertCanAny(ctx, ["games.read", "uploads.write"]);
  const p = await (await cols.gamePackages()).findOne({ _id: oid(id) }, { projection: { manifest: 0 }, maxTimeMS: queryTimeout() });
  if (!p) throw notFound("Package");
  const g = p.gameId ? await (await cols.games()).findOne({ _id: p.gameId }, { projection: { source: 1 }, maxTimeMS: queryTimeout() }) : null;
  return toPackageDTO(p, g?.source.packageId);
}

/** Validate + store a ZIP for a game. A ready package auto-activates when the game has none. */
export async function uploadGamePackage(ctx: AdminActor, id: string, zip: Buffer): Promise<{ package: PackageDTO; activated: boolean }> {
  assertCan(ctx, "uploads.write");
  assertCanAny(ctx, WRITE_ANY);
  const _id = oid(id);
  const games = await cols.games();
  const g = await games.findOne({ _id }, { projection: { slug: 1, source: 1, createdBy: 1 }, maxTimeMS: queryTimeout() });
  if (!g) throw notFound("Game");
  assertCanEditGame(ctx, g);
  const pkg = await processGameZip(zip, { uploadedBy: ctx.user._id, gameId: _id });
  let activated = false;
  if (pkg.status === "ready" && g.source.type === "package" && !g.source.packageId) {
    const res = await games.updateOne({ _id, "source.packageId": { $in: [null] } }, { $set: { "source.packageId": pkg._id, updatedAt: new Date(), updatedBy: ctx.user._id } });
    activated = res.modifiedCount === 1;
  }
  await auditAdmin(ctx, pkg.status === "ready" ? "package.upload" : "package.rejected", { type: "game", id: _id }, {
    packageId: pkg._id.toHexString(),
    version: pkg.version,
    status: pkg.status,
    scan: pkg.scan.status,
    zipBytes: pkg.zipBytes,
    fileCount: pkg.fileCount,
    errors: pkg.errors.length,
    activated,
  });
  return { package: toPackageDTO(pkg, activated ? pkg._id : g.source.packageId), activated };
}

export async function activateGamePackage(ctx: AdminActor, id: string, raw: unknown): Promise<PackageDTO> {
  assertCan(ctx, "uploads.write");
  assertCanAny(ctx, WRITE_ANY);
  const _id = oid(id);
  const owner = await (await cols.games()).findOne({ _id }, { projection: { createdBy: 1 }, maxTimeMS: queryTimeout() });
  if (!owner) throw notFound("Game");
  assertCanEditGame(ctx, owner);
  const { packageId } = activatePackageSchema.parse(raw);
  const pid = oid(packageId);
  const pkg = await (await cols.gamePackages()).findOne({ _id: pid, gameId: _id }, { projection: { manifest: 0 }, maxTimeMS: queryTimeout() });
  if (!pkg) throw notFound("Package");
  if (pkg.status !== "ready") throw new ApiError("conflict", "Only packages that passed validation can be activated.");
  const g = await (await cols.games()).findOneAndUpdate(
    { _id },
    { $set: { "source.packageId": pid, updatedAt: new Date(), updatedBy: ctx.user._id } },
    { projection: { source: 1, slug: 1 }, maxTimeMS: queryTimeout() },
  );
  if (!g) throw notFound("Game");
  await auditAdmin(ctx, "package.activate", { type: "game", id: _id }, { packageId, version: pkg.version, previous: g.source.packageId?.toHexString() ?? null });
  return toPackageDTO(pkg, pid);
}

/** Admin-only preview launch for any status (public pages only launch published games). */
export async function previewLaunch(ctx: AdminActor, id: string): Promise<{ game: GameEditDTO; launch: LaunchDTO | null; problem: string | null } | null> {
  assertCan(ctx, "games.read");
  const g = await (await cols.games()).findOne({ _id: oid(id) }, { maxTimeMS: queryTimeout() });
  if (!g) return null;
  const pkg = g.source.packageId ? await (await cols.gamePackages()).findOne({ _id: g.source.packageId }, { maxTimeMS: queryTimeout() }) : null;
  const launch = launchFor(g, pkg, (await getSiteSettings()).embedAllowlist);
  return { game: toEdit(g, ctx), launch, problem: launch ? null : await isLaunchable(g) };
}

/** Live slug availability for editors (games, categories, tags, collections, pages). */
export async function slugAvailable(ctx: AdminActor, rawQuery: unknown): Promise<{ available: boolean; valid: boolean }> {
  const q = slugCheckQuerySchema.parse(rawQuery);
  const valid = q.slug.length <= 80 && q.slug.split("-").every((part) => /^[a-z0-9]+$/.test(part));
  if (!valid) return { available: false, valid };
  const exclude = q.excludeId ? oid(q.excludeId) : null;
  const filter = exclude ? { slug: q.slug, _id: { $ne: exclude } } : { slug: q.slug };
  const opts = { projection: { _id: 1 }, maxTimeMS: queryTimeout() };
  let found: unknown;
  switch (q.type) {
    case "game":
      assertCanAny(ctx, WRITE_ANY);
      found = await (await cols.games()).findOne(filter, opts);
      break;
    case "category":
      assertCan(ctx, "taxonomy.write");
      found = await (await cols.categories()).findOne(filter, opts);
      break;
    case "tag":
      assertCan(ctx, "taxonomy.write");
      found = await (await cols.tags()).findOne(filter, opts);
      break;
    case "collection":
      assertCan(ctx, "taxonomy.write");
      found = await (await cols.collections()).findOne(filter, opts);
      break;
    case "page":
      assertCan(ctx, "content.write");
      found = await (await cols.staticPages()).findOne(filter, opts);
      break;
  }
  return { available: !found, valid };
}
