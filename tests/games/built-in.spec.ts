/**
 * The games that ship with the site. Each one boots under the site's own content security
 * policy, plays itself for a simulated minute, survives every graphics setting and restarts.
 * A few games then go through the messages the player page exchanges with them.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Frame, type Page } from "@playwright/test";
import { replay2048 } from "../../src/lib/games/replay-2048";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const games = JSON.parse(readFileSync(path.join(root, "src/content/games.json"), "utf8")) as { slug: string; title: string; achievements: { id: string }[]; rewards: { name: string }[] }[];

interface Hooks {
  phase: string;
  score: number;
  state: { phase: string; score: number; tier: string; ended: boolean; time: number } & Record<string, unknown>;
  start(): void; menu(): void; pause(): void; auto(v: boolean): void; seed(n: number): void;
  step(n?: number, dt?: number, draw?: boolean): void;
  tier(t: "low" | "medium" | "high"): Promise<void> | void;
}
type GameWindow = Window & { __BV_TEST__: Hooks };
interface Message { type: string; payload: Record<string, unknown> }
type HostWindow = Window & { __messages: Message[]; __adLog: { dir: "in" | "out"; type: string }[]; bvSend(type: string, payload?: object): void };

function watch(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.location().url.endsWith("/favicon.ico")) errors.push(m.text()); });
  return errors;
}

test.describe("every built-in game", () => {
  for (const g of games) {
    test(`${g.slug} plays, changes graphics and restarts`, async ({ page }) => {
      const errors = watch(page);
      await page.goto(`/play/${g.slug}/?manual&bg&q=low`);
      await page.waitForFunction(() => "__BV_TEST__" in window, null, { timeout: 60_000 });
      await expect(page).toHaveTitle(g.title);

      const run = await page.evaluate(() => {
        const t = (window as unknown as GameWindow).__BV_TEST__;
        const bad: string[] = [];
        const check = (at: string) => { const s = t.state; if (!Number.isFinite(s.score) || s.score < 0) bad.push(`${at}: score ${s.score}`); for (const [k, v] of Object.entries(s)) if (typeof v === "number" && Number.isNaN(v)) bad.push(`${at}: ${k} is NaN`); };
        t.seed(3); t.start(); check("start"); t.auto(true);
        let best = 0;
        for (let i = 0; i < 60 && t.phase === "play" && !t.state.ended; i++) { t.step(60, 1 / 60, false); best = Math.max(best, t.score); check(`second ${i + 1}`); }
        t.step(1);
        return { bad, best, time: t.state.time };
      });
      expect(run.bad).toEqual([]);
      expect(run.time).toBeGreaterThan(0.9);

      for (const tier of ["medium", "high", "low"] as const) {
        await page.evaluate(async (v) => { const t = (window as unknown as GameWindow).__BV_TEST__; await t.tier(v); t.step(2); }, tier);
        expect(await page.evaluate(() => (window as unknown as GameWindow).__BV_TEST__.state.tier)).toBe(tier);
      }

      const again = await page.evaluate(() => { const t = (window as unknown as GameWindow).__BV_TEST__; t.menu(); t.step(2); t.auto(false); t.start(); t.step(2); return { phase: t.phase, ended: t.state.ended }; });
      expect(again).toEqual({ phase: "play", ended: false });
      expect(errors).toEqual([]);
    });
  }
});

/** Opens a game inside the test host, framed the way the player page does it. */
async function embed(page: Page, slug: string, query = ""): Promise<Frame> {
  await page.goto(`/games/_harness/host.html?play=${slug}${query}`);
  await expect.poll(() => count(page, "ready")).toBe(1);
  await page.waitForFunction(() => { const w = document.querySelector("iframe")?.contentWindow as GameWindow | null; return !!w && "__BV_TEST__" in w; }, null, { timeout: 60_000 });
  const frame = page.frames().find((f) => f.url().includes(`/play/${slug}/`));
  if (!frame) throw new Error("no game frame");
  return frame;
}
const count = (page: Page, type: string) => page.evaluate((t) => (window as unknown as HostWindow).__messages.filter((m) => m.type === t).length, type);
const last = (page: Page, type: string) => page.evaluate((t) => (window as unknown as HostWindow).__messages.filter((m) => m.type === t).pop()?.payload ?? null, type);
const send = (page: Page, type: string, payload: object = {}) => page.evaluate(([t, p]) => (window as unknown as HostWindow).bvSend(t as string, p as object), [type, payload] as const);
const phase = (f: Frame) => f.evaluate(() => (window as unknown as GameWindow).__BV_TEST__.phase);
/** Ends the run right away, the way a crash does. */
const finish = (f: Frame, score = 40) => f.evaluate((v) => { const t = (window as unknown as { __BV_TEST__: { game: { score: number; end(o: object): void } } }).__BV_TEST__; t.game.score = v; t.game.end({ delay: 0.01 }); }, score);

test.describe("player page messages", () => {
  // These are about messages, not pictures: a small frame keeps machines that draw in software quick.
  test.use({ viewport: { width: 640, height: 400 } });

  test("autostart, pause, resume and restart", async ({ page }) => {
    const errors = watch(page), f = await embed(page, "gale-climb", "&autostart=1");
    await expect.poll(() => phase(f)).toBe("play");
    await send(page, "pause");
    await expect.poll(() => phase(f)).toBe("pause");
    await send(page, "resume");
    await expect.poll(() => phase(f)).toBe("play");
    await send(page, "restart");
    await expect.poll(() => phase(f)).toBe("play");
    expect(errors).toEqual([]);
  });

  test("a finished run is reported once and the best score comes back", async ({ page }) => {
    const f = await embed(page, "star-swing", "&autostart=1");
    await expect.poll(() => phase(f)).toBe("play");
    await finish(f, 120);
    await expect.poll(() => count(page, "gameover")).toBe(1);
    expect(await last(page, "gameover")).toMatchObject({ score: 120 });
    expect(await last(page, "save")).toMatchObject({ data: { best: 120, runs: 1 } });
    await page.reload();
    await expect.poll(() => count(page, "ready")).toBe(1);
    await expect(page.frameLocator("iframe").locator(".bst")).toHaveText(/120/);
  });

  test("graphics changed inside the game are told to the page, and the other way round", async ({ page }) => {
    const f = await embed(page, "penguin-parade");
    await send(page, "quality", { quality: "medium" });
    await expect.poll(() => f.evaluate(() => (window as unknown as GameWindow).__BV_TEST__.state.tier)).toBe("medium");
    await f.locator('[data-a="settings"]').first().click();
    await f.locator('.pausev .seg button', { hasText: "Low" }).click();
    await expect.poll(() => last(page, "pref")).toMatchObject({ quality: "low" });
  });

  test("a reward brings the player back exactly once", async ({ page }) => {
    const f = await embed(page, "gale-climb", "&autostart=1&ads=interstitial,reward:continue&adsim=double");
    await expect.poll(() => phase(f)).toBe("play");
    await finish(f);
    await f.locator(".over .btn.ad").click();
    await expect.poll(() => phase(f)).toBe("play");
    expect(await page.evaluate(() => (window as unknown as HostWindow).__adLog.filter((e) => e.type === "reward_granted").length)).toBe(2);
    await finish(f);
    await expect.poll(() => phase(f)).toBe("over");
    await expect(f.locator(".over .btn.ad")).toHaveCount(0); // once per run
    expect(await last(page, "gameover")).toMatchObject({ stats: { continued: 1 } });
  });

  test("a dismissed reward leaves the run finished", async ({ page }) => {
    const f = await embed(page, "last-light", "&autostart=1&ads=reward:continue,reward:extra-life&adsim=dismissed");
    await expect.poll(() => phase(f)).toBe("play");
    await finish(f);
    await expect.poll(() => phase(f)).toBe("over");
    const offer = f.locator(".over .btn.ad");
    if (await offer.count()) { await offer.click(); await page.waitForTimeout(900); }
    expect(await phase(f)).toBe("over");
  });

  test("an ad between two runs holds the next one back until it is over", async ({ page }) => {
    const f = await embed(page, "gale-climb", "&autostart=1&ads=interstitial&adsim=shown");
    await expect.poll(() => phase(f)).toBe("play");
    await finish(f);
    await expect.poll(() => phase(f)).toBe("over");
    await f.locator('.over [data-a="again"]').click();
    await expect.poll(() => page.evaluate(() => (window as unknown as HostWindow).__adLog.map((e) => e.type))).toEqual(["ad_break_request", "ad_pause", "ad_resume", "ad_break_done"]);
    await expect.poll(() => phase(f)).toBe("play");
  });
});

test("Frost 2048 sends a replay the server can check", async ({ page }) => {
  await page.goto("/play/frost-2048/?manual&bg&q=low");
  await page.waitForFunction(() => "__BV_TEST__" in window, null, { timeout: 60_000 });
  const over = await page.evaluate(async () => {
    const t = (window as unknown as GameWindow).__BV_TEST__, out: { score: number; replay: { seed: number; moves: string } | null }[] = [];
    // Opened on its own, the game's messages come back to its own window.
    window.addEventListener("message", (e) => { const m = e.data as Message; if (m.type === "gameover") out.push(m.payload as never); });
    t.seed(11); t.start(); t.auto(true);
    for (let i = 0; i < 4000 && t.phase === "play"; i++) t.step(60, 1 / 60, false);
    await new Promise((r) => setTimeout(r, 200));
    return out[0] ?? null;
  });
  expect(over?.replay).toBeTruthy();
  expect(replay2048(over!.replay!.seed, over!.replay!.moves)).toMatchObject({ ok: true, over: true, score: over!.score });
});
