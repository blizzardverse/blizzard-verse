import "server-only";
import { ObjectId } from "mongodb";
import { CATEGORIES, GAMES } from "@/content/catalog";
import type { Game } from "@/content/types";
import { cols } from "@/server/db/collections";
import type { GameDoc } from "@/server/models/types";
import { buildSearchText } from "@/server/services/admin/search-text";

/**
 * Database records for the games that ship with the site. The site runs without them; ratings,
 * leaderboards, reports and statistics need a record to attach to, and the admin needs one to
 * take a game offline. Texts, scoring rules and achievements follow the code on every run;
 * status, statistics and dates are never touched once a record exists.
 */
const ICONS: Record<string, string> = { runners: "bolt", puzzle: "puzzle", arcade: "joystick", racing: "flag", sports: "trophy", action: "bolt" };
const title = (slug: string) => slug.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

/** Everything the code decides about a game. */
function fromCode(g: Game, categoryId: ObjectId | null, tagIds: ObjectId[], category: string | null): Omit<GameDoc, "_id" | "status" | "publishAt" | "publishedAt" | "stats" | "createdAt" | "updatedAt" | "createdBy" | "updatedBy" | "flags" | "editorialPriority" | "seo"> {
  return {
    slug: g.slug,
    title: g.title,
    shortDescription: g.line,
    description: g.about,
    instructions: g.how,
    controls: g.controls.map((c) => ({ ...c })),
    categoryId,
    tagIds,
    devices: [...g.devices],
    orientation: g.orientation,
    aspectRatio: "16:9",
    minViewport: { width: 320, height: 480 },
    capabilities: { restart: true, mute: true, save: true },
    scoring: { ...g.scoring },
    achievements: g.achievements.map((a) => ({ ...a })),
    source: { type: "built-in", packageId: null, url: null },
    images: { thumbnail: `/art/${g.slug}/og.jpg`, banner: `/art/${g.slug}/wide.avif`, icon: null },
    searchText: buildSearchText(g.title, g.tags.map(title), category),
  };
}

export interface BuiltInSync { created: number; updated: number }

export async function syncBuiltInGames(now = new Date()): Promise<BuiltInSync> {
  const [games, categories, tags] = await Promise.all([cols.games(), cols.categories(), cols.tags()]);
  await Promise.all([
    ...CATEGORIES.map((c, order) => categories.updateOne({ slug: c.slug }, { $setOnInsert: { _id: new ObjectId(), slug: c.slug, name: c.name, icon: ICONS[c.slug] ?? "joystick", description: c.intro, artwork: null, order, visible: true, seo: {}, createdAt: now, updatedAt: now } }, { upsert: true })),
    ...[...new Set(GAMES.flatMap((g) => g.tags))].map((slug) => tags.updateOne({ slug }, { $setOnInsert: { _id: new ObjectId(), slug, name: title(slug), visible: true, createdAt: now, updatedAt: now } }, { upsert: true })),
  ]);
  const byCategory = new Map((await categories.find({}, { projection: { slug: 1, name: 1 } }).toArray()).map((c) => [c.slug, c]));
  const byTag = new Map((await tags.find({}, { projection: { slug: 1 } }).toArray()).map((t) => [t.slug, t._id]));
  const known = new Map((await games.find({ slug: { $in: GAMES.map((g) => g.slug) } }, { projection: { slug: 1, source: 1 } }).toArray()).map((d) => [d.slug, d]));

  const out: BuiltInSync = { created: 0, updated: 0 };
  for (const [i, g] of GAMES.entries()) {
    const cat = byCategory.get(g.category), code = fromCode(g, cat?._id ?? null, g.tags.flatMap((t) => byTag.get(t) ?? []), cat?.name ?? null), doc = known.get(g.slug);
    if (doc) {
      // Records from before the redesign pointed at an uploaded package of the same game.
      const res = await games.updateOne({ _id: doc._id }, { $set: { ...code, updatedAt: now } });
      out.updated += res.modifiedCount;
      continue;
    }
    const released = new Date(`${g.released}T00:00:00Z`);
    await games.insertOne({
      _id: new ObjectId(), ...code,
      flags: { featured: false, trending: false, popular: false, editorsPick: false },
      editorialPriority: Math.max(0, GAMES.length - i),
      status: "published", publishAt: null, publishedAt: released > now ? now : released,
      seo: {}, stats: { plays: 0, ratingSum: 0, ratingCount: 0, favorites: 0 },
      createdAt: now, updatedAt: now, createdBy: null, updatedBy: null,
    });
    out.created++;
  }
  return out;
}
