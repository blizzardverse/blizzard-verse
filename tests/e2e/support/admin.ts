import { expect } from "@playwright/test";
import { jsonOf, type AdminApi } from "./fixtures";

export interface GameEdit {
  id: string;
  slug: string;
  title: string;
  status: string;
  images: { thumbnail: string | null };
}

/** Body accepted by POST/PUT /api/admin/games (same shape the admin game editor sends). */
export function draftGamePayload(title: string, slug: string, extra: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    title,
    slug,
    shortDescription: `${title}: an e2e test game.`,
    description: "",
    instructions: "",
    controls: [],
    categoryId: null,
    tagIds: [],
    devices: ["desktop", "mobile", "tablet"],
    orientation: "any",
    aspectRatio: "3:4",
    minViewport: { width: 320, height: 480 },
    capabilities: { restart: true, mute: true, save: false },
    scoring: { enabled: false, maxScore: 1_000_000, maxScorePerSecond: 1000, minDurationMs: 3000, lowerIsBetter: false, replay: "none" },
    achievements: [],
    source: { type: "package", url: null },
    images: { thumbnail: null, banner: null, icon: null },
    flags: { featured: false, trending: false, popular: false, editorsPick: false },
    editorialPriority: 0,
    seo: { title: null, description: null, canonicalUrl: null, ogImage: null, noindex: false },
    ...extra,
  };
}

export async function createDraftGame(api: AdminApi, title: string, slug: string, extra: Partial<Record<string, unknown>> = {}): Promise<GameEdit> {
  const res = await api.post("/api/admin/games", draftGamePayload(title, slug, extra));
  expect(res.status(), await res.text()).toBe(201);
  return (await jsonOf<{ game: GameEdit }>(res)).game;
}

/** Thumbnail URL of a seeded game (an image in the media store, valid for admin image fields). */
export async function seededThumbnail(api: AdminApi, slug = "frost-2048"): Promise<string> {
  const res = await api.request.get(`/api/v1/games/${slug}`);
  expect(res.status()).toBe(200);
  const g = await jsonOf<{ thumbnail: string | null }>(res);
  if (!g.thumbnail) throw new Error(`seeded game ${slug} has no thumbnail (docs/screens/${slug}.png missing?)`);
  return g.thumbnail;
}
