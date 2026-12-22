import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { closeMongo, db } from "@/server/db/client";
import { ensureIndexes } from "@/server/db/indexes";
import type { GameDoc, GameScoringConfig } from "@/server/models/types";
import { redisClient } from "@/server/security/rate-limit";
import { LocalStorageDriver, setStorageDriverForTests } from "@/server/storage";
import { processGameZip } from "@/server/services/packages";
import { ensureDefaults } from "@/server/services/setup/defaults";
import { buildZip, INDEX_HTML } from "./zip-writer";

/** Fresh per-file database (name set in setup-env.ts) + temp local storage. */
export async function setupIntegrationDb(): Promise<{ storageDir: string }> {
  const storageDir = await mkdtemp(join(tmpdir(), "bv-int-storage-"));
  setStorageDriverForTests(new LocalStorageDriver(storageDir));
  await ensureIndexes();
  await ensureDefaults();
  return { storageDir };
}

export async function teardownIntegrationDb(storageDir: string): Promise<void> {
  try {
    await (await db()).dropDatabase();
  } finally {
    await closeMongo();
    await redisClient()?.quit().catch(() => undefined);
    await rm(storageDir, { recursive: true, force: true });
  }
}

export const PLAIN_SCORING: GameScoringConfig = { enabled: true, maxScore: 10_000, maxScorePerSecond: 100, minDurationMs: 1000, lowerIsBetter: false, replay: "none" };
export const SCORING_2048: GameScoringConfig = { enabled: true, maxScore: 4_000_000, maxScorePerSecond: 6000, minDurationMs: 1000, lowerIsBetter: false, replay: "2048-v1" };

let counter = 0;

export async function createCategory(slug = `cat-${++counter}`, name = `Category ${counter}`) {
  const now = new Date();
  const doc = { _id: new ObjectId(), slug, name, description: `${name} games`, icon: null, artwork: null, order: counter, visible: true, seo: {}, createdAt: now, updatedAt: now };
  await (await cols.categories()).insertOne(doc);
  return doc;
}

export async function createTag(slug: string) {
  const now = new Date();
  const doc = { _id: new ObjectId(), slug, name: slug, visible: true, createdAt: now, updatedAt: now };
  await (await cols.tags()).insertOne(doc);
  return doc;
}

export async function createGame(over: Partial<GameDoc> & { slug: string }): Promise<GameDoc> {
  const now = new Date();
  let packageId = over.source?.packageId ?? null;
  if (!over.source) {
    const pkg = await processGameZip(buildZip([{ name: "index.html", data: INDEX_HTML }, { name: "game.js", data: "1" }]), { uploadedBy: null, gameId: null });
    packageId = pkg._id;
  }
  const doc: GameDoc = {
    _id: new ObjectId(),
    title: over.slug.replace(/-/g, " "),
    shortDescription: "A test game",
    description: "Test description",
    instructions: "Play",
    controls: [],
    categoryId: null,
    tagIds: [],
    devices: ["desktop", "mobile"],
    orientation: "any",
    aspectRatio: "16:9",
    minViewport: { width: 320, height: 480 },
    capabilities: { restart: true, mute: true, save: false },
    scoring: PLAIN_SCORING,
    achievements: [{ id: "first-win", name: "First win", description: "Win once" }],
    source: { type: "package", packageId, url: null },
    images: { thumbnail: null, banner: null, icon: null },
    flags: { featured: false, trending: false, popular: false, editorsPick: false },
    editorialPriority: 0,
    status: "published",
    publishAt: null,
    publishedAt: now,
    seo: {},
    stats: { plays: 0, ratingSum: 0, ratingCount: 0, favorites: 0 },
    searchText: over.slug.replace(/-/g, " "),
    createdAt: now,
    updatedAt: now,
    ...over,
  };
  await (await cols.games()).insertOne(doc);
  return doc;
}
