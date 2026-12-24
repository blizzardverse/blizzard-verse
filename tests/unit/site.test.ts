/** The public site: built-in catalogue, titles, search, and what happens when no services are configured. */
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { catalog } from "../../scripts/build-catalog";
import { OWN_PUBLISHER_ID, PUBLISHER_ID_RE, monetizationEnvIssues, parseMonetizationEnv } from "@/config/monetization";
import { artUrl } from "@/content/art";
import { CATEGORIES, COLLECTIONS, GAMES, SEARCH_INDEX, STAGE_SLUGS, gameBySlug, isNew, relatedGames, shelfOrder } from "@/content/catalog";
import { contrast, lockup, measure } from "@/content/lockup";
import { pageTexts } from "@/content/pages";
import { searchGames } from "@/content/search";
import { parseGameMessage } from "@/lib/client/bridge";
import { fromCms, resetCmsState, servicesConfigured } from "@/server/content/cms";
import { siteUrl } from "@/server/content/url";
import { PLAY_CSP, buildPublicCsp } from "@/server/security/headers";

const root = path.resolve(__dirname, "../..");
const art = (slug: string, f: string) => path.join(root, "public/art", slug, f);

describe("built-in catalogue", () => {
  it("matches the game manifests (run `pnpm games:catalog` after editing one)", () => {
    expect(JSON.parse(JSON.stringify(catalog()))).toEqual(GAMES);
  });

  it("every game is complete: texts, controls, tips, category and pictures", () => {
    const cats = new Set<string>(CATEGORIES.map((c) => c.slug));
    for (const g of GAMES) {
      expect(cats.has(g.category), g.slug).toBe(true);
      expect(g.line.length, g.slug).toBeGreaterThan(20);
      expect(g.line.length, g.slug).toBeLessThanOrEqual(120);
      expect(g.about.length, g.slug).toBeGreaterThan(80);
      expect(g.controls.length, g.slug).toBeGreaterThan(0);
      expect(g.tips.length, g.slug).toBe(3);
      expect(new Set(g.achievements.map((a) => a.id)).size, g.slug).toBe(g.achievements.length);
      for (const f of ["globe.avif", "globe-s.avif", "clip.mp4", "wide.avif", "og.jpg"]) expect(existsSync(art(g.slug, f)), `${g.slug}/${f}`).toBe(true);
      expect(statSync(art(g.slug, "globe-s.avif")).size, g.slug).toBeLessThan(40_000);
    }
  });

  it("a new cover gets a new address, so nobody sees yesterday's one", () => {
    for (const g of GAMES) expect(artUrl(g, "wide.avif")).toMatch(new RegExp(`^/art/${g.slug}/wide\\.avif\\?v=[0-9a-f]{8}$`));
    expect(new Set(GAMES.map((g) => g.art.v)).size).toBe(GAMES.length);
  });

  it("shelves only name games that exist, and none is empty", () => {
    for (const c of COLLECTIONS) for (const s of c.games) expect(gameBySlug(s), `${c.slug}: ${s}`).not.toBeNull();
    for (const c of CATEGORIES) expect(GAMES.some((g) => g.category === c.slug), c.slug).toBe(true);
    for (const s of STAGE_SLUGS) expect(gameBySlug(s)?.art.hero, s).toBe(true);
    expect(new Set(shelfOrder().map((g) => g.slug)).size).toBe(GAMES.length);
  });

  it("recommends other games and stops calling a game new after a while", () => {
    for (const g of GAMES) {
      const r = relatedGames(g, 6);
      expect(r).toHaveLength(6);
      expect(r.map((x) => x.slug)).not.toContain(g.slug);
    }
    const latest = GAMES.reduce((a, g) => (g.released > a.released ? g : a));
    expect(isNew(latest, Date.parse(latest.released) + 86_400_000)).toBe(true);
    expect(isNew(latest, Date.parse(latest.released) + 60 * 86_400_000)).toBe(false);
  });

  it("white titles are readable on every game's colour", () => {
    for (const g of GAMES) {
      expect(contrast(g.theme.deep, "#ffffff"), g.slug).toBeGreaterThanOrEqual(7);
      expect(contrast(g.theme.accent, g.theme.onAccent), g.slug).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("title lockups", () => {
  it("set every line to the same length", () => {
    for (const title of [...GAMES.map((g) => g.title), "The Long Road To Nowhere In Particular"]) {
      const l = lockup(title);
      expect(l.lines.map((x) => x.t).join(" "), title).toBe(title);
      for (const line of l.lines) {
        expect(line.w).toBeGreaterThanOrEqual(50);
        expect(line.w).toBeLessThanOrEqual(150);
        if (line.w > 50 && line.w < 150) expect(Math.abs(measure(line.t, line.w) - l.em), `${title}: ${line.t}`).toBeLessThan(0.02);
      }
    }
  });
});

describe("search", () => {
  const first = (q: string) => searchGames(q, SEARCH_INDEX)[0];
  it("finds games by title, by everyday words and by the start of a word", () => {
    expect(first("2048")).toBe("frost-2048");
    expect(first("snake")).toBe("ice-serpent");
    expect(first("cricket")).toBe("sixer-smash");
    expect(searchGames("car", SEARCH_INDEX)).toEqual(expect.arrayContaining(["turbo-traffic", "drift-rally"]));
    expect(searchGames("RUNN", SEARCH_INDEX)).toContain("metro-dash");
  });
  it("treats input as plain words", () => {
    expect(searchGames("", SEARCH_INDEX)).toEqual([]);
    expect(searchGames(".*", SEARCH_INDEX)).toEqual([]);
    expect(searchGames("zzzzzz", SEARCH_INDEX)).toEqual([]);
    expect(searchGames("a".repeat(5000), SEARCH_INDEX)).toEqual([]);
  });
});

describe("without working services", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
    resetCmsState();
  });

  it("the site falls back to its built-in content instead of failing", async () => {
    process.env.SESSION_SECRET = "";
    resetCmsState();
    expect(servicesConfigured()).toBe(false);
    let asked = false;
    expect(await fromCms("x", async () => { asked = true; return 1; }, 0)).toBe(0);
    expect(asked).toBe(false);
  });

  it("a failing database costs one attempt, not one per visitor", async () => {
    let tries = 0;
    const broken = async () => { tries++; throw new Error("down"); };
    expect(await fromCms("x", broken, "own")).toBe("own");
    expect(await fromCms("x", broken, "own")).toBe("own");
    expect(tries).toBe(1);
  });

  it("uses the Vercel domain when APP_URL is still the local example", () => {
    process.env.APP_URL = "http://localhost:3000";
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "blizzard-verse.vercel.app";
    expect(siteUrl()).toBe("https://blizzard-verse.vercel.app");
    process.env.APP_URL = "https://play.example.com/";
    expect(siteUrl()).toBe("https://play.example.com");
  });

  it("legal and help pages never show template placeholders", () => {
    for (const accounts of [false, true]) for (const p of pageTexts({ brand: "BlizzardVerse", email: null, count: GAMES.length, accounts })) {
      expect(p.body.length, p.slug).toBeGreaterThan(200);
      expect(p.body, p.slug).not.toMatch(/configure in admin|lorem ipsum/i);
      expect(p.body, p.slug).not.toMatch(/\[[A-Z][A-Z ]+\]|TODO|undefined|false/);
    }
  });

  it("the privacy page tells about accounts only where players can make one", () => {
    const text = (accounts: boolean) => pageTexts({ brand: "BlizzardVerse", email: null, count: GAMES.length, accounts }).map((p) => p.body).join("\n");
    expect(text(true)).toContain("## If you make an account");
    expect(text(false)).not.toContain("](/account)");
  });
});

describe("ads", () => {
  it("the publisher id in the code is the one in ads.txt", () => {
    expect(OWN_PUBLISHER_ID).toMatch(PUBLISHER_ID_RE);
    expect(readFileSync(path.join(root, "public/ads.txt"), "utf8")).toContain(`google.com, ${OWN_PUBLISHER_ID.replace("ca-", "")}, DIRECT, f08c47fec0942fa0`);
  });
  it("turning ads on needs nothing but the mode, and stays off by default", () => {
    expect(monetizationEnvIssues({ NEXT_PUBLIC_ADS_MODE: "enabled" }, "production")).toEqual([]);
    expect(parseMonetizationEnv({ NEXT_PUBLIC_ADSENSE_PUBLISHER_ID: OWN_PUBLISHER_ID }, "production").config.adsMode).toBe("disabled");
  });
});

describe("policies for prerendered pages and games", () => {
  it("public pages load nothing from other hosts while ads are off", () => {
    const csp = buildPublicCsp({ isDev: false, ads: false });
    expect(csp).toContain("script-src 'self' 'unsafe-inline';");
    expect(csp).toContain("connect-src 'self';");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("unsafe-eval");
    expect(buildPublicCsp({ isDev: false, ads: true })).toMatch(/script-src [^;]*https:/);
  });
  it("games may start WebAssembly but never eval, and only this site may frame them", () => {
    expect(PLAY_CSP).toContain("script-src 'self' 'wasm-unsafe-eval';");
    expect(PLAY_CSP).not.toMatch(/'unsafe-eval'|https?:/);
    expect(PLAY_CSP).toContain("frame-ancestors 'self'");
  });
});

describe("preferences sent by a game", () => {
  it("accepts known values only", () => {
    expect(parseGameMessage({ bv: 1, type: "pref", payload: { quality: "low", muted: true } })).toEqual({ type: "pref", quality: "low", muted: true });
    expect(parseGameMessage({ bv: 1, type: "pref", payload: { quality: "ultra" } })).toBeNull();
    expect(parseGameMessage({ bv: 1, type: "pref", payload: {} })).toBeNull();
  });
});
