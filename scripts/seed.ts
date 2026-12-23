/**
 * First content for a new database. Safe to run again at any time:
 *  - indexes, roles, settings, menus and pages (the defaults)
 *  - one record per game that ships with the site, so ratings, leaderboards, reports and
 *    statistics have something to attach to (the daily job keeps them up to date)
 *  - with --sample, the sample package games/snow-tap through the same pipeline as an upload
 */
import "./lib/admin-env";
import { ObjectId } from "mongodb";
import { cols } from "../src/server/db/collections";
import { ensureIndexes } from "../src/server/db/indexes";
import { syncBuiltInGames } from "../src/server/services/games/built-in";
import { firstPartyManifestSchema } from "../src/server/services/games/manifest";
import { processGameZip } from "../src/server/services/packages";
import { validateZipBuffer, DEFAULT_ZIP_LIMITS } from "../src/server/services/packages/zip";
import { ensureDefaults } from "../src/server/services/setup/defaults";
import { packageGame } from "./lib/package";
import { runMain } from "./lib/shutdown";

const SAMPLE = "snow-tap";

async function addSample(now: Date): Promise<void> {
  const games = await cols.games();
  if (await games.findOne({ slug: SAMPLE }, { projection: { _id: 1 } })) { console.log(`↻ ${SAMPLE}: already there`); return; }
  const zip = await packageGame(SAMPLE);
  const m = firstPartyManifestSchema.parse((await validateZipBuffer(zip, DEFAULT_ZIP_LIMITS)).manifest);
  const pkg = await processGameZip(zip, { uploadedBy: null, gameId: null });
  if (pkg.status !== "ready") throw new Error(`${SAMPLE}: package rejected: ${pkg.errors.join("; ")}`);
  const category = await (await cols.categories()).findOne({ slug: m.category }, { projection: { _id: 1 } });
  const _id = new ObjectId();
  await games.insertOne({
    _id, slug: m.slug, title: m.title, shortDescription: m.shortDescription, description: m.description, instructions: m.instructions, controls: m.controls,
    categoryId: category?._id ?? null, tagIds: [], devices: m.devices, orientation: m.orientation ?? "any", aspectRatio: m.aspectRatio ?? "16:9", minViewport: m.minViewport ?? { width: 320, height: 480 },
    capabilities: m.capabilities, scoring: { ...m.scoring, lowerIsBetter: m.scoring.lowerIsBetter ?? false, replay: m.scoring.replay ?? "none" }, achievements: m.achievements ?? [],
    source: { type: "package", packageId: pkg._id, url: null }, images: { thumbnail: "/art/app-512.png", banner: null, icon: null },
    flags: { featured: false, trending: false, popular: false, editorsPick: false }, editorialPriority: -10,
    status: "published", publishAt: null, publishedAt: now, seo: {}, stats: { plays: 0, ratingSum: 0, ratingCount: 0, favorites: 0 }, searchText: `${m.title} ${m.tags.join(" ")}`.toLowerCase(),
    createdAt: now, updatedAt: now, createdBy: null, updatedBy: null,
  });
  await (await cols.gamePackages()).updateOne({ _id: pkg._id }, { $set: { gameId: _id } });
  console.log(`✓ ${SAMPLE}: published`);
}

runMain(async () => {
  const now = new Date();
  await ensureIndexes();
  await ensureDefaults();
  const res = await syncBuiltInGames(now);
  console.log(`✓ built-in games: ${res.created} added, ${res.updated} updated`);
  if (process.argv.includes("--sample")) await addSample(now);
});
