import data from "./games.json";
import { norm, type SearchEntry } from "./search";
import type { Category, CategorySlug, Collection, Game } from "./types";

/** Every built-in game. No database: the list is generated from the game manifests at build time. */
export const GAMES = data as unknown as readonly Game[];

const BY_SLUG = new Map(GAMES.map((g) => [g.slug, g]));

export function gameBySlug(slug: string): Game | null {
  return BY_SLUG.get(slug) ?? null;
}

/**
 * Where a built-in game is served from. Browsers were once told to keep this file for a week, and an
 * old copy asks for scripts that no longer exist. The number makes it a new address.
 */
export const playUrl = (slug: string): string => `/play/${slug}/index.html?v=2`;

export function gamesBySlugs(slugs: readonly string[]): Game[] {
  return slugs.flatMap((s) => BY_SLUG.get(s) ?? []);
}

export const CATEGORIES: readonly Category[] = [
  {
    slug: "runners",
    name: "Runners",
    title: "Runners",
    intro: "You never stop moving. The only question is how far you get.",
    more: "Endless runners start easy and speed up until you slip. Every run is a little different, a good one takes three minutes, and the best line is usually the scary one. Swipe on a phone or use the arrow keys on a keyboard.",
  },
  {
    slug: "puzzle",
    name: "Puzzles",
    title: "Puzzles",
    intro: "No timer breathing down your neck. Just a board and your next move.",
    more: "Merge numbers, fit blocks, sort trains, crack ice, cut gems and stack planets. Your best score is saved in this browser, so you can put a puzzle down and come back to beat it.",
  },
  {
    slug: "arcade",
    name: "Arcade",
    title: "Arcade games",
    intro: "One rule, one button, one more go.",
    more: "You will understand each of these within five seconds and still be playing five minutes later. Most of them work with a single thumb.",
  },
  {
    slug: "racing",
    name: "Racing",
    title: "Racing games",
    intro: "Fast cars, tight gaps, no licence needed.",
    more: "Slide a rally car down a frozen pass, thread a supercar through evening traffic, or bring a wobbling tower of parcels home in one piece. Near misses score higher than playing it safe.",
  },
  {
    slug: "sports",
    name: "Sports",
    title: "Sports and table games",
    intro: "Cricket, basketball, carrom and golf in orbit, each boiled down to its best moment.",
    more: "Time the shot, flick the ball, line up the striker. Real physics decide the rest.",
  },
  {
    slug: "action",
    name: "Action",
    title: "Action games",
    intro: "Something is coming. Be ready before it arrives.",
    more: "Hold a graveyard with one torch, fly a ship through a wall of bullets, defend a snowy pass with towers, or outdig the frost. These are the games with waves, bosses and upgrades.",
  },
];

export function categoryBySlug(slug: string): Category | null {
  return CATEGORIES.find((c) => c.slug === slug) ?? null;
}

export function gamesInCategory(slug: CategorySlug): Game[] {
  return GAMES.filter((g) => g.category === slug);
}

export const COLLECTIONS: readonly Collection[] = [
  { slug: "only-here", name: "Only here", intro: "Ideas we made up ourselves. You will not find these anywhere else.", games: ["cocoa-corner", "stage-fright", "gale-climb", "deep-drill", "penguin-parade", "orbit-golf", "wobble-haul", "star-swing", "bumper-floe", "shunt-yard"] },
  { slug: "one-thumb", name: "One thumb is enough", intro: "Games you can play standing on a bus with one hand on the rail.", games: ["gale-climb", "star-swing", "sky-stack", "helix-plunge", "blade-spin", "hop-crossing", "hoop-heat", "penguin-parade", "glacier-dash", "metro-dash", "neon-descent"] },
  { slug: "five-minutes", name: "Five minutes to spare", intro: "Short runs that end on their own, so you can too.", games: ["cocoa-corner", "bumper-floe", "blade-spin", "hoop-heat", "deep-drill", "sixer-smash", "crystal-cascade", "orchard-slash", "helix-plunge", "frostbite-sweeper"] },
  { slug: "deep-winter", name: "Deep winter", intro: "Snow, ice and one very determined penguin.", games: ["cocoa-corner", "penguin-parade", "powder-rush", "bumper-floe", "glacier-dash", "frost-2048", "frost-blocks", "frostbite-sweeper", "ice-serpent", "frostline-defense", "drift-rally", "hop-crossing"] },
  { slug: "after-dark", name: "After dark", intro: "Turn the lights down first. These worlds glow.", games: ["last-light", "star-swing", "neon-descent", "nova-strike", "orbit-golf", "planet-merge", "crystal-cascade", "turbo-traffic"] },
];

export function collectionBySlug(slug: string): Collection | null {
  return COLLECTIONS.find((c) => c.slug === slug) ?? null;
}

/** The worlds that take turns on the home page stage. */
export const STAGE_SLUGS = ["metro-dash", "last-light", "idol-escape", "powder-rush", "nova-strike", "sixer-smash", "turbo-traffic", "hop-crossing"] as const;

/** Newest first, then alphabetical, so the order never changes between builds. */
export function newestGames(): Game[] {
  return [...GAMES].sort((a, b) => b.released.localeCompare(a.released) || a.title.localeCompare(b.title));
}

export const NEW_GAME_DAYS = 45;
const LATEST = GAMES.reduce((d, g) => (g.released > d ? g.released : d), "");
/** Only the most recent batch counts as new, and only for a while. */
export function isNew(game: Pick<Game, "released">, now: number): boolean {
  return game.released >= LATEST && now - Date.parse(game.released) < NEW_GAME_DAYS * 86_400_000;
}

/** Similar games: shared tags count most, then the same category. */
export function relatedGames(game: Game, limit = 6): Game[] {
  const tags = new Set(game.tags);
  return GAMES.filter((g) => g.slug !== game.slug)
    .map((g) => ({ g, s: g.tags.reduce((n, t) => n + (tags.has(t) ? 2 : 0), 0) + (g.category === game.category ? 3 : 0) }))
    .sort((a, b) => b.s - a.s || a.g.title.localeCompare(b.g.title))
    .slice(0, limit)
    .map((x) => x.g);
}

/** Games that suit the front page shelf first: a mix of categories instead of the alphabet. */
export function shelfOrder(): Game[] {
  const lead = ["gale-climb", "metro-dash", "cocoa-corner", "frost-2048", "last-light", "stage-fright", "penguin-parade", "wobble-haul", "sky-stack", "carrom-king", "idol-escape", "deep-drill", "planet-merge", "turbo-traffic", "orbit-golf", "hop-crossing", "crystal-cascade", "bumper-floe", "sixer-smash", "shunt-yard", "powder-rush", "star-swing", "orchard-slash", "nova-strike", "bubble-frenzy", "glacier-dash", "drift-rally", "blade-spin"];
  const first = gamesBySlugs(lead);
  const used = new Set(first.map((g) => g.slug));
  return [...first, ...newestGames().filter((g) => !used.has(g.slug))];
}

/** Everyday words people type that never appear in a title. */
const ALIASES: Record<string, string> = {
  "metro-dash": "subway train runner", "idol-escape": "temple ruins run", "frost-2048": "numbers twos", "ice-serpent": "snake worm", "frost-blocks": "wood block falling blocks", "crystal-cascade": "candy jewels gems",
  "frostbite-sweeper": "mines bombs", "hop-crossing": "road chicken frog traffic", "orchard-slash": "fruit cut slice", "planet-merge": "watermelon drop", "bubble-frenzy": "bubble shooter pop", "helix-plunge": "helix jump bounce",
  "neon-descent": "slope ball", "sixer-smash": "cricket match bat ball bowling batting bowler wicket t20 one day stadium india pakistan", "carrom-king": "board striker", "blade-spin": "knife throw", "hoop-heat": "basketball dunk", "turbo-traffic": "car driving highway", "drift-rally": "car driving snow", "last-light": "zombie shooting gun", "nova-strike": "space shooter ship", "frostline-defense": "td tower", "sky-stack": "tower building",
  "star-swing": "rope swing hook space", "orbit-golf": "mini golf planets gravity space", "bumper-floe": "sumo knockout battle push ice", "shunt-yard": "train sorting railway wagons sort", "wobble-haul": "truck cargo delivery balance hill driving", "penguin-parade": "crowd count master runner gates", "gale-climb": "platformer jump obby umbrella tower climb", "deep-drill": "digging mining miner dig", "stage-fright": "level devil trap troll platformer theatre theater puzzle rage", "cocoa-corner": "cooking restaurant cafe kitchen food serving coffee shop papa curling",
};

export const SEARCH_INDEX: readonly SearchEntry[] = GAMES.map((g) => ({
  slug: g.slug,
  title: g.title,
  words: norm([g.title, g.category, CATEGORIES.find((c) => c.slug === g.category)?.name ?? "", g.tags.join(" "), g.line, ALIASES[g.slug] ?? ""].join(" ")),
}));
