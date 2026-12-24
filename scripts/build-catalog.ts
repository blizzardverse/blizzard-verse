/**
 * Turns every games/src/<slug>/manifest.json into src/content/games.json, the list the site is
 * built from. Run after adding or editing a game: `pnpm games:catalog`. CI runs it with --check.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lockup, theme } from "../src/content/lockup";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "games/src");
const art = path.join(root, "public/art");
/** Where the character stands in the wide picture (0 = left edge, 1 = right edge). Narrow screens crop around it. */
const FOCUS: Record<string, number> = { "gale-climb": 0.76, "cocoa-corner": 0.62, "stage-fright": 0.68, "star-swing": 0.73, "planet-merge": 0.63, "neon-descent": 0.6, "frost-2048": 0.56, "frostbite-sweeper": 0.6, "ice-serpent": 0.62, "frostline-defense": 0.6, "carrom-king": 0.6 };
const has = (slug: string, file: string) => existsSync(path.join(art, slug, file));
/** One short fingerprint for everything in a game's art folder. */
const stamp = (slug: string) => {
  const dir = path.join(art, slug), hash = createHash("sha256");
  if (existsSync(dir)) for (const f of readdirSync(dir).sort()) hash.update(f).update(readFileSync(path.join(dir, f)));
  return hash.digest("hex").slice(0, 8);
};

export function catalog(): unknown[] {
  return readdirSync(src)
    .filter((d) => existsSync(path.join(src, d, "manifest.json")) && existsSync(path.join(src, d, "game.ts")))
    .sort()
    .map((d) => {
      const m = JSON.parse(readFileSync(path.join(src, d, "manifest.json"), "utf8"));
      return {
        slug: m.slug, title: m.title, line: m.shortDescription, about: m.description, how: m.instructions, controls: m.controls, tips: m.tips ?? [], category: m.category, tags: m.tags,
        devices: m.devices, orientation: m.orientation, scoring: m.scoring, achievements: m.achievements, rewards: m.ads?.rewarded ?? [], breaks: m.ads?.interstitial === true,
        released: m.released, version: m.version, theme: theme(m.palette), lockup: lockup(m.title), art: { v: stamp(d), clip: has(d, "clip.mp4"), hero: has(d, "hero.avif") && has(d, "hero-cut.avif"), live: has(d, "hero.mp4"), focus: FOCUS[d] ?? 0.66 },
      };
    });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.join(root, "src/content/games.json");
  const next = JSON.stringify(catalog(), null, 1) + "\n";
  if (process.argv.includes("--check")) {
    if (readFileSync(file, "utf8") !== next) {
      console.error("src/content/games.json is out of date. Run: pnpm games:catalog");
      process.exit(1);
    }
  } else {
    writeFileSync(file, next);
    console.log(`${JSON.parse(next).length} games written to src/content/games.json (${(statSync(file).size / 1024).toFixed(0)} KB)`);
  }
}
