import { notFound } from "next/navigation";
import type { CategoryDTO, GameCardDTO, GameDetailDTO } from "@/types/dto";
import { Hero } from "@/components/public/hero";
import { GameGrid } from "@/components/public/game-card";
import { CategoryTiles } from "@/components/public/category-tiles";
import { FavoriteButton } from "@/components/public/game/favorite-button";
import { PlayerLauncher } from "@/components/public/game/player-launcher";
import { SpotlightField } from "@/components/motion/spotlight-field";
import { SiteMotionToggle } from "@/components/motion/lab-controls";
import frost2048 from "../../../../../docs/screens/frost-2048.png";
import glacierDash from "../../../../../docs/screens/glacier-dash.png";
import iceSerpent from "../../../../../docs/screens/ice-serpent.png";
import crystalCascade from "../../../../../docs/screens/crystal-cascade.png";

/**
 * /motion-lab/public: the REAL public components (Hero, GameGrid/GameCard,
 * CategoryTiles, FavoriteButton, PlayerLauncher) with their motion integrated,
 * on mock DTOs, so they can be checked without MongoDB. Dev only.
 */
export const dynamic = "force-dynamic";

const seo = { title: null, description: null, canonicalUrl: null, ogImage: null, noindex: false };
const arts = [frost2048, glacierDash, iceSerpent, crystalCascade];
const names: [string, string, string][] = [
  ["frost-2048", "Frost 2048", "Puzzle"],
  ["glacier-dash", "Glacier Dash", "Action"],
  ["ice-serpent", "Ice Serpent", "Arcade"],
  ["crystal-cascade", "Crystal Cascade", "Puzzle"],
];

function card(i: number): GameCardDTO {
  const [slug, title, cat] = names[i % names.length] ?? ["x", "X", "Puzzle"];
  return {
    id: `g${i}`,
    slug,
    title,
    shortDescription: "Slide frozen tiles together until they fuse into 2048. Every merge cracks a little more ice.",
    thumbnail: arts[i % arts.length]?.src ?? null,
    category: { slug: cat.toLowerCase(), name: cat },
    devices: ["desktop", "mobile"],
    plays: 128_400 - i * 9_000,
    rating: { average: 4.6, count: 312 },
    isNew: i === 1,
    flags: { featured: true, trending: false, editorsPick: false },
  };
}

function detail(i: number): GameDetailDTO {
  return {
    ...card(i),
    description: "",
    instructions: "",
    controls: [],
    tags: [],
    orientation: "any",
    aspectRatio: "16:9",
    minViewport: { width: 320, height: 480 },
    capabilities: { restart: true, mute: true, save: false },
    scoring: { enabled: false, lowerIsBetter: false },
    achievements: [],
    banner: null,
    icon: null,
    launch: null,
    publishedAt: null,
    updatedAt: "2026-12-01T00:00:00.000Z",
    seo,
  };
}

const categories: CategoryDTO[] = ["Puzzle", "Action", "Racing", "Strategy", "Arcade", "Casual"].map((n, i) => ({
  id: `c${i}`,
  slug: n.toLowerCase(),
  name: n,
  description: "",
  icon: n.toLowerCase(),
  artwork: null,
  gameCount: 3 + i,
  seo,
}));

export default function PublicMotionLab() {
  if (process.env.NODE_ENV === "production") notFound();
  const games = Array.from({ length: 12 }, (_, i) => card(i));
  const lead = detail(0);
  return (
    <main id="main">
      <SpotlightField />
      <div className="mx-auto flex max-w-[90rem] flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-10">
        <p className="font-display text-lg font-semibold">Motion lab: public components</p>
        <SiteMotionToggle />
      </div>
      <Hero title="Featured this week" subtitle={null} games={[{ ...lead, banner: lead.thumbnail }, detail(1), detail(2), detail(3)]} ctaLabel="Browse games" ctaHref="/games" />
      <div className="mx-auto flex max-w-[90rem] flex-col gap-14 px-4 py-12 sm:px-6 lg:px-10">
        <section aria-labelledby="cats" id="categories">
          <h2 id="cats" className="mb-4 text-2xl font-semibold">
            Categories
          </h2>
          <CategoryTiles categories={categories} />
        </section>
        <section aria-labelledby="grid" id="grid-section">
          <h2 id="grid" className="mb-4 text-2xl font-semibold">
            All games
          </h2>
          <GameGrid games={games} />
        </section>
        <section aria-labelledby="detail" id="detail-section" className="flex flex-col gap-4">
          <h2 id="detail" className="text-2xl font-semibold">
            Game page pieces
          </h2>
          <div className="max-w-3xl">
            <PlayerLauncher
              game={{ id: "g0", slug: lead.slug, title: lead.title, thumbnail: lead.thumbnail, banner: lead.thumbnail, launch: { kind: "embed", url: "https://example.com/" }, capabilities: lead.capabilities, scoring: lead.scoring, orientation: "any", aspectRatio: "16:9", achievements: [], devices: lead.devices, categorySlug: "puzzle" }}
              preAd={null}
              postAd={null}
              leaderboardsEnabled={false}
            />
          </div>
          <div>
            <FavoriteButton id="g0" slug={lead.slug} title={lead.title} />
          </div>
        </section>
      </div>
    </main>
  );
}
