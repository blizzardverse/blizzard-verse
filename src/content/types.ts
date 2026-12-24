/** Shapes of the built-in catalogue (src/content/games.json, written by scripts/build-catalog.mjs). */
export interface GameTheme {
  /** Page background for the game. White text on it is always AA. */
  deep: string;
  mid: string;
  from: string;
  to: string;
  accent: string;
  onAccent: string;
  soft: string;
}

/** A title set as a block: each line has its own letter width (%), so all lines are equally long. */
export interface Lockup {
  em: number;
  /** `gap` keeps a line clear of the letters with tails above it. */
  lines: { t: string; w: number; gap?: boolean }[];
}

export interface GameArt {
  /** Changes whenever one of the pictures or films does. Part of every address, so a browser never shows yesterday's cover. */
  v: string;
  /** Moving cover shown inside the snow globe. */
  clip: boolean;
  /** Wide and tall hero stills with a cut-out of the character. */
  hero: boolean;
  /** Moving hero (colour and cut-out packed in one video). */
  live: boolean;
  /** Where the character stands across the wide picture, 0 to 1. Narrow screens crop around it. */
  focus: number;
}

export type CategorySlug = "runners" | "puzzle" | "arcade" | "racing" | "sports" | "action";

export interface Game {
  slug: string;
  title: string;
  line: string;
  about: string;
  how: string;
  controls: { input: string; action: string }[];
  tips: string[];
  category: CategorySlug;
  tags: string[];
  devices: ("desktop" | "mobile" | "tablet")[];
  orientation: "any" | "portrait" | "landscape";
  scoring: { enabled: boolean; maxScore: number; maxScorePerSecond: number; minDurationMs: number; lowerIsBetter: boolean; replay: "none" | "2048-v1" };
  achievements: { id: string; name: string; description: string }[];
  rewards: { name: string; label: string }[];
  breaks: boolean;
  released: string;
  version: string;
  theme: GameTheme;
  lockup: Lockup;
  art: GameArt;
}

export interface Category {
  slug: CategorySlug;
  name: string;
  /** Heading on the category page. */
  title: string;
  intro: string;
  more: string;
}

export interface Collection {
  slug: string;
  name: string;
  intro: string;
  games: string[];
}
