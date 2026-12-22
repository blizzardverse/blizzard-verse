import { ObjectId } from "mongodb";
import { describe, expect, it } from "vitest";
import type { AdPlacementDoc, BannerDoc, CategoryDoc, GameDoc, GamePackageDoc, TagDoc } from "@/server/models/types";
import { assertNoSensitiveFields } from "@/server/security/dlp";
import { toAdSlotDTO } from "@/server/services/ads/public";
import { categoryMapFrom, toGameCard, toGameDetail } from "@/server/services/games/mappers";
import { toBannerDTO } from "@/server/services/settings";
import { toSeoDTO } from "@/server/services/shared/mappers";
import { toCategoryDTO } from "@/server/services/taxonomy/public";

/**
 * DLP guard: public DTO mappers are allow-lists. Fixtures deliberately carry every
 * internal/PII field a document can hold; none may appear in the mapped output.
 */
const admin = new ObjectId();
const audited = { createdAt: new Date(), updatedAt: new Date(), createdBy: admin, updatedBy: admin };
const seo = { title: "T", description: "D", canonicalUrl: "https://example.com/x", ogImage: null, noindex: false };

const category: CategoryDoc = { _id: new ObjectId(), slug: "puzzle", name: "Puzzle", description: "d", icon: "grid", artwork: null, order: 1, visible: true, seo, ...audited };
const tag: TagDoc = { _id: new ObjectId(), slug: "2048", name: "2048", visible: true, ...audited };
const pkgId = new ObjectId();
const pkg: GamePackageDoc = {
  _id: pkgId,
  gameId: null,
  version: "1.0.0",
  storagePrefix: `games/${pkgId.toHexString()}/`,
  entry: "index.html",
  fileCount: 3,
  totalBytes: 100,
  zipBytes: 80,
  sha256: "a".repeat(64),
  status: "ready",
  scan: { status: "clean", engine: "clamav", detail: null },
  errors: [],
  manifest: { secret: "x" },
  uploadedBy: admin,
  createdAt: new Date(),
};
const game: GameDoc = {
  _id: new ObjectId(),
  slug: "frost-2048",
  title: "Frost 2048",
  shortDescription: "s",
  description: "d",
  instructions: "i",
  controls: [{ input: "Arrows", action: "Move" }],
  categoryId: category._id,
  tagIds: [tag._id],
  devices: ["desktop", "mobile"],
  orientation: "any",
  aspectRatio: "1:1",
  minViewport: { width: 320, height: 480 },
  capabilities: { restart: true, mute: true, save: true },
  scoring: { enabled: true, maxScore: 1_000_000, maxScorePerSecond: 1000, minDurationMs: 1000, lowerIsBetter: false, replay: "none" },
  achievements: [{ id: "a", name: "A", description: "B" }],
  source: { type: "package", packageId: pkg._id, url: null },
  images: { thumbnail: null, banner: null, icon: null },
  flags: { featured: true, trending: false, popular: false, editorsPick: false },
  editorialPriority: 0,
  status: "published",
  publishedAt: new Date(),
  seo,
  stats: { plays: 10, ratingSum: 9, ratingCount: 2, favorites: 1 },
  searchText: "frost 2048",
  ...audited,
};
const banner: BannerDoc = { _id: new ObjectId(), name: "internal name", kind: "announcement", message: "Hi", linkLabel: "Go", linkHref: "/games", image: null, active: true, dismissible: true, ...audited };
const ad: AdPlacementDoc = { _id: new ObjectId(), key: "pre_game", name: "Pre", enabled: true, provider: "house", house: { imageUrl: "/x.png", href: "/games", alt: "a" }, skipAfterSeconds: 5, ...audited };

describe("public DTO mappers never expose internal or personal fields", () => {
  const cmap = categoryMapFrom([category]);
  const outputs: [string, unknown][] = [
    ["toGameCard", toGameCard(game, cmap)],
    ["toGameDetail", toGameDetail(game, { categoryMap: cmap, tags: [tag], pkg, embedAllowlist: [] })],
    ["toCategoryDTO", toCategoryDTO(category, 3)],
    ["toBannerDTO", toBannerDTO(banner)],
    ["toAdSlotDTO", toAdSlotDTO(ad)],
    ["toSeoDTO", toSeoDTO(seo)],
  ];
  for (const [name, out] of outputs) {
    it(name, () => {
      expect(out).toBeTruthy();
      expect(() => assertNoSensitiveFields(out)).not.toThrow();
      // Also no ObjectId/Date instances leak (DTOs are plain JSON).
      expect(JSON.parse(JSON.stringify(out))).toEqual(out);
    });
  }
});
