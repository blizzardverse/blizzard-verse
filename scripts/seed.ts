/**
 * Idempotent demo/initial content:
 *  - categories (puzzle/action/racing/strategy/arcade/casual) and tags from manifests
 *  - every games/<slug> package (dist-games/<slug>.zip if present, else packaged
 *    on the fly) through processGameZip — the same pipeline as admin uploads
 *  - published games from manifest metadata (existing games keep admin edits;
 *    only a changed package is swapped in)
 *  - thumbnails/banners from docs/screens/<slug>.png via uploadImage
 *  - a few collections and a homepage config that uses every section type
 */
import "./lib/admin-env";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import sharp from "sharp";
import { cols } from "../src/server/db/collections";
import { ensureIndexes } from "../src/server/db/indexes";
import type { CategoryDoc, GameDoc, HomepageSection, TagDoc } from "../src/server/models/types";
import { buildSearchText } from "../src/server/services/admin/search-text";
import { firstPartyManifestSchema, type FirstPartyManifest } from "../src/server/services/games/manifest";
import { uploadImage } from "../src/server/services/media";
import { processGameZip } from "../src/server/services/packages";
import { validateZipBuffer, DEFAULT_ZIP_LIMITS } from "../src/server/services/packages/zip";
import { ensureDefaults } from "../src/server/services/setup/defaults";
import { DIST_DIR, listGameSlugs, packageGame } from "./lib/package";
import { runMain } from "./lib/shutdown";

const CATEGORIES: { slug: string; name: string; icon: string; description: string }[] = [
  { slug: "puzzle", name: "Puzzle", icon: "puzzle", description: "Logic, numbers and pattern games that reward planning over reflexes. Take your time, think a few moves ahead and enjoy the click when it all fits." },
  { slug: "action", name: "Action", icon: "bolt", description: "Fast games about timing, dodging and quick decisions. Short runs, rising difficulty and plenty of reasons to hit restart." },
  { slug: "racing", name: "Racing", icon: "flag", description: "Drift, steer and chase the clock. Learn the lines, shave off seconds and beat your best lap." },
  { slug: "strategy", name: "Strategy", icon: "chess", description: "Plan defenses, manage resources and outthink waves of opponents. Games where every placement matters." },
  { slug: "arcade", name: "Arcade", icon: "joystick", description: "Classic pick-up-and-play arcade action with simple controls, high scores and one-more-try loops." },
  { slug: "casual", name: "Casual", icon: "sparkles", description: "Relaxed games for a quick break. Easy to start, satisfying to master, no pressure." },
];

const titleCase = (slug: string) => slug.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

async function loadZip(slug: string): Promise<Buffer> {
  const p = join(DIST_DIR, `${slug}.zip`);
  return existsSync(p) ? readFile(p) : packageGame(slug);
}

async function upsertCategories(now: Date): Promise<Map<string, CategoryDoc>> {
  const c = await cols.categories();
  for (const [i, cat] of CATEGORIES.entries()) {
    await c.updateOne(
      { slug: cat.slug },
      { $setOnInsert: { _id: new ObjectId(), ...cat, artwork: null, order: i, visible: true, seo: {}, createdAt: now, updatedAt: now } },
      { upsert: true },
    );
  }
  const all = await c.find({}).limit(500).toArray();
  return new Map(all.map((x) => [x.slug, x]));
}

async function upsertTags(slugs: string[], now: Date): Promise<Map<string, TagDoc>> {
  const t = await cols.tags();
  for (const slug of new Set(slugs)) {
    await t.updateOne({ slug }, { $setOnInsert: { _id: new ObjectId(), slug, name: titleCase(slug), visible: true, createdAt: now, updatedAt: now } }, { upsert: true });
  }
  const all = await t.find({ slug: { $in: [...new Set(slugs)] } }).toArray();
  return new Map(all.map((x) => [x.slug, x]));
}

async function screenshotImages(slug: string, title: string): Promise<{ thumbnail: string | null; banner: string | null }> {
  const p = join("docs", "screens", `${slug}.png`);
  if (!existsSync(p)) return { thumbnail: null, banner: null };
  const src = await readFile(p);
  const make = async (w: number, h: number, alt: string) => {
    const bytes = await sharp(src).resize(w, h, { fit: "cover", position: "attention" }).webp({ quality: 82 }).toBuffer();
    const doc = await uploadImage({ bytes, filename: `${slug}-${w}x${h}.webp`, declaredType: "image/webp" }, { alt, uploadedBy: null });
    return doc.url;
  };
  return { thumbnail: await make(640, 360, `${title} gameplay`), banner: await make(1280, 720, `${title} banner`) };
}

function gameDocFrom(m: FirstPartyManifest, ctx: { packageId: ObjectId; category: CategoryDoc | undefined; tags: TagDoc[]; index: number; now: Date; images: { thumbnail: string | null; banner: string | null } }): GameDoc {
  const { index: i, now } = ctx;
  return {
    _id: new ObjectId(),
    slug: m.slug,
    title: m.title,
    shortDescription: m.shortDescription,
    description: m.description,
    instructions: m.instructions,
    controls: m.controls,
    categoryId: ctx.category?._id ?? null,
    tagIds: ctx.tags.map((t) => t._id),
    devices: m.devices,
    orientation: m.orientation ?? "any",
    aspectRatio: m.aspectRatio ?? "16:9",
    minViewport: m.minViewport ?? { width: 320, height: 480 },
    capabilities: m.capabilities,
    scoring: { ...m.scoring, lowerIsBetter: m.scoring.lowerIsBetter ?? false, replay: m.scoring.replay ?? "none" },
    achievements: m.achievements ?? [],
    source: { type: "package", packageId: ctx.packageId, url: null },
    images: { thumbnail: ctx.images.thumbnail, banner: ctx.images.banner, icon: null },
    flags: { featured: i < 3, trending: i % 2 === 0, popular: i % 3 === 0, editorsPick: i % 3 === 1 },
    editorialPriority: Math.max(0, 10 - i),
    status: "published",
    publishAt: null,
    // Staggered so "new" and "newest" sorting have something to show.
    publishedAt: new Date(now.getTime() - i * 2 * 86400_000),
    seo: {},
    stats: { plays: 0, ratingSum: 0, ratingCount: 0, favorites: 0 },
    searchText: buildSearchText(m.title, ctx.tags.map((t) => t.name), ctx.category?.name ?? null),
    createdAt: now,
    updatedAt: now,
    createdBy: null,
    updatedBy: null,
  };
}

runMain(async () => {
  const now = new Date();
  await ensureIndexes();
  await ensureDefaults();
  const categories = await upsertCategories(now);
  const games = await cols.games();
  const packages = await cols.gamePackages();
  const seeded: GameDoc[] = [];

  const slugs = await listGameSlugs();
  for (const [index, slug] of slugs.entries()) {
    const zip = await loadZip(slug);
    const validated = await validateZipBuffer(zip, DEFAULT_ZIP_LIMITS);
    const parsed = firstPartyManifestSchema.safeParse(validated.manifest ?? {});
    if (!parsed.success) {
      console.error(`✗ ${slug}: manifest incomplete: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
      continue;
    }
    const m = parsed.data;
    const tagMap = await upsertTags(m.tags, now);
    const tags = m.tags.flatMap((t) => {
      const d = tagMap.get(t);
      return d ? [d] : [];
    });
    const existing = await games.findOne({ slug: m.slug });
    const sha = createHash("sha256").update(zip).digest("hex");
    const activePkg = existing?.source.packageId ? await packages.findOne({ _id: existing.source.packageId }) : null;

    let packageId = activePkg?._id ?? null;
    if (!activePkg || activePkg.sha256 !== sha || activePkg.status !== "ready") {
      const pkg = await processGameZip(zip, { uploadedBy: null, gameId: existing?._id ?? null });
      if (pkg.status !== "ready") {
        console.error(`✗ ${slug}: package rejected: ${pkg.errors.join("; ")}`);
        continue;
      }
      packageId = pkg._id;
    }
    if (!packageId) continue;

    if (existing) {
      await games.updateOne({ _id: existing._id }, { $set: { "source.packageId": packageId, updatedAt: now } });
      await packages.updateOne({ _id: packageId }, { $set: { gameId: existing._id } });
      seeded.push({ ...existing, source: { ...existing.source, packageId } });
      console.log(`↻ ${slug}: exists (package ${packageId.equals(activePkg?._id ?? new ObjectId()) ? "unchanged" : "updated"})`);
      continue;
    }
    const images = await screenshotImages(slug, m.title);
    const doc = gameDocFrom(m, { packageId, category: categories.get(m.category), tags, index, now, images });
    await games.insertOne(doc);
    await packages.updateOne({ _id: packageId }, { $set: { gameId: doc._id } });
    seeded.push(doc);
    console.log(`✓ ${slug}: published${images.thumbnail ? " with screenshots" : ""}`);
  }

  // Collections (only created once; admins own them afterwards).
  const collections = await cols.collections();
  const bySlugCat = (cat: string) => seeded.filter((g) => g.categoryId && categories.get(cat)?._id.equals(g.categoryId));
  const specs = [
    { slug: "brain-teasers", name: "Brain Teasers", description: "Puzzles and strategy games that reward a bit of thinking.", games: [...bySlugCat("puzzle"), ...bySlugCat("strategy")] },
    { slug: "quick-breaks", name: "Quick Breaks", description: "Fast arcade and action games for a five-minute break.", games: [...bySlugCat("arcade"), ...bySlugCat("action"), ...bySlugCat("casual")] },
    { slug: "staff-favourites", name: "Staff Favourites", description: "The games our team keeps coming back to.", games: seeded.filter((g) => g.flags.editorsPick || g.flags.featured) },
  ];
  let firstCollectionId: ObjectId | null = null;
  for (const [i, s] of specs.entries()) {
    if (s.games.length === 0) continue;
    const res = await collections.findOneAndUpdate(
      { slug: s.slug },
      { $setOnInsert: { _id: new ObjectId(), slug: s.slug, name: s.name, description: s.description, artwork: null, gameIds: s.games.map((g) => g._id), order: i, visible: true, seo: {}, createdAt: now, updatedAt: now } },
      { upsert: true, returnDocument: "after" },
    );
    firstCollectionId ??= res?._id ?? null;
  }

  // Banner + homepage config using every section type (only when none exists).
  const configs = await cols.homepageConfigs();
  if (!(await configs.findOne({}))) {
    const bannerId = new ObjectId();
    await (await cols.banners()).insertOne({
      _id: bannerId,
      name: "Welcome promotion",
      kind: "promotion",
      message: "Every game here runs instantly in your browser — no downloads, no sign-up.",
      linkLabel: "Browse all games",
      linkHref: "/games",
      image: null,
      active: true,
      startsAt: null,
      endsAt: null,
      dismissible: false,
      createdAt: now,
      updatedAt: now,
    });
    const sec = (type: HomepageSection["type"], title: string, extra: Partial<HomepageSection> = {}): HomepageSection => ({
      id: randomUUID(), type, title, subtitle: null, visible: true, limit: 12, display: "row", ...extra,
    });
    const sections: HomepageSection[] = [
      sec("hero", "Featured", { limit: 3, gameIds: seeded.filter((g) => g.flags.featured).map((g) => g._id) }),
      sec("trending", "Trending now", { ctaLabel: "See all", ctaHref: "/games?filter=trending" }),
      sec("ad", "Advertisement", { adPlacementKey: "home_top" }),
      sec("recently_added", "New games", { ctaLabel: "See all", ctaHref: "/games?sort=newest" }),
      sec("popular_categories", "Browse categories", { limit: 6 }),
      sec("editors_picks", "Editor's picks", { display: "grid", limit: 8 }),
      sec("banner", "Play instantly", { bannerId }),
      sec("collection", "Brain teasers", { collectionId: firstCollectionId }),
      sec("most_played", "Most played", { ctaLabel: "See all", ctaHref: "/games?sort=popular" }),
      sec("custom_games", "Quick picks", { gameIds: seeded.slice(0, 6).map((g) => g._id), display: "grid", limit: 6 }),
      sec("recommended", "Recommended for you"),
      sec("ad", "Advertisement", { adPlacementKey: "home_mid" }),
    ];
    await configs.insertOne({ _id: new ObjectId(), version: 1, status: "published", sections, publishAt: null, publishedAt: now, note: "Initial homepage (seed)", createdAt: now, createdBy: null });
    console.log("✓ homepage config published");
  }
  console.log(`Seed complete: ${seeded.length}/${slugs.length} games.`);
});
