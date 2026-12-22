/**
 * SDK v2 ad messages, exercised through games/_harness/host.html and its
 * fake host ad simulator (`?ads=...&adsim=...`, test-only code in the harness).
 *
 * Proves: no ad traffic without host capabilities (standalone behaviour
 * unchanged), interstitial pause → resume around a genuine transition,
 * reward granted exactly once (even if the host sends it twice), dismissed /
 * unavailable rewards end the run normally, silent hosts time out, and
 * continued runs are marked `stats.continued = 1`.
 *
 * Run: PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers pnpm exec playwright test -c tests/games/playwright.games-ads.config.ts
 */
import { test, expect, type Page, type Frame } from "@playwright/test";

interface BVMessage {
  bv: number;
  type: string;
  payload?: Record<string, unknown>;
}
interface AdLogEntry {
  dir: "in" | "out";
  type: string;
  payload?: Record<string, unknown>;
}
type Hook = (...args: unknown[]) => unknown;
type TestWindow = Window & { __BV_TEST__: Record<string, unknown> & { state: unknown } };
type HostWindow = Window & { __messages: BVMessage[]; __adLog: AdLogEntry[] };

interface Ctx {
  page: Page;
  frame: Frame;
  errors: string[];
}

async function open(page: Page, slug: string, query = ""): Promise<Ctx> {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !/favicon/i.test(m.text())) errors.push(`[console] ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`[pageerror] ${e.message}`));
  await page.goto(`/games/_harness/host.html?game=${slug}${query}`);
  await expect.poll(async () => (await messages(page)).some((m) => m.type === "ready")).toBe(true);
  const frame = page.frames().find((f) => f.url().includes(`/games/${slug}/index.html`));
  if (!frame) throw new Error(`frame for ${slug} not found`);
  await frame.waitForFunction(() => "__BV_TEST__" in window);
  return { page, frame, errors };
}
function messages(page: Page): Promise<BVMessage[]> {
  return page.evaluate(() => (window as unknown as HostWindow).__messages);
}
function adLog(page: Page): Promise<AdLogEntry[]> {
  return page.evaluate(() => (window as unknown as HostWindow).__adLog);
}
function state<T>(c: Ctx): Promise<T> {
  return c.frame.evaluate(() => (window as unknown as TestWindow).__BV_TEST__.state) as Promise<T>;
}
function hook<T = unknown>(c: Ctx, fn: string, ...args: unknown[]): Promise<T> {
  return c.frame.evaluate(
    ([name, rest]) => {
      const h = (window as unknown as TestWindow).__BV_TEST__[name];
      if (typeof h !== "function") throw new Error(`no test hook ${name}`);
      return (h as Hook)(...rest);
    },
    [fn, args] as [string, unknown[]],
  ) as Promise<T>;
}
function sdk<T>(c: Ctx, expr: "ads" | "version"): Promise<T> {
  return c.frame.evaluate((e) => {
    const bv = (window as unknown as { BV: Record<string, unknown> }).BV;
    const v = bv[e];
    return (typeof v === "function" ? (v as () => unknown)() : v) as never;
  }, expr) as Promise<T>;
}
async function gameovers(page: Page) {
  return (await messages(page)).filter((m) => m.type === "gameover");
}
const count = (log: AdLogEntry[], type: string, dir?: "in" | "out") => log.filter((e) => e.type === type && (!dir || e.dir === dir)).length;

interface SDefense { mode: string; wave: number; waveActive: boolean }
interface SLight { mode: string; hp: number; over: boolean; continued: boolean; awaitingReward: boolean }
interface SDash { mode: string; over: boolean; running: boolean; continued: boolean }
interface SOrchard { mode: string; lives: number; over: boolean; continued: boolean }

async function frostlineAtWave1(c: Ctx) {
  await c.frame.locator("#td-play").click();
  await hook(c, "setWave", 1); // wave 1 cleared, build phase
  const s = await state<SDefense>(c);
  expect(s.waveActive).toBe(false);
}

test.describe("SDK v2 ads", () => {
  test("v1 hosts: no ad capabilities → no ad messages, wave starts immediately", async ({ page }) => {
    const c = await open(page, "frostline-defense");
    expect(await sdk<number>(c, "version")).toBe(2);
    expect(await sdk<{ interstitial: boolean }>(c, "ads")).toEqual({ interstitial: false, rewarded: [] });
    await frostlineAtWave1(c);
    await c.frame.locator("#td-wave").click();
    const s = await state<SDefense>(c);
    expect(s.wave).toBe(2);
    expect(s.waveActive).toBe(true);
    expect((await messages(page)).some((m) => m.type.startsWith("ad_"))).toBe(false);
    expect(c.errors).toEqual([]);
  });

  test("never before the first wave (no artificial transition)", async ({ page }) => {
    const c = await open(page, "frostline-defense", "&ads=interstitial&adsim=shown");
    await c.frame.locator("#td-play").click();
    await c.frame.locator("#td-wave").click();
    expect((await state<SDefense>(c)).wave).toBe(1);
    expect(count(await adLog(page), "ad_break_request", "in")).toBe(0);
  });

  test("interstitial between waves: pause + mute → resume → next wave", async ({ page }) => {
    const c = await open(page, "frostline-defense", "&ads=interstitial&adsim=shown");
    await frostlineAtWave1(c);
    await c.frame.locator("#td-wave").click();
    await expect.poll(async () => count(await adLog(page), "ad_pause")).toBe(1);
    let s = await state<SDefense>(c);
    expect(s.mode).toBe("paused"); // game paused while the ad is up
    expect(s.wave).toBe(1);
    const req = (await adLog(page)).find((e) => e.type === "ad_break_request");
    expect(req?.payload).toMatchObject({ breakType: "next", name: "wave-2" });
    await expect.poll(async () => (await state<SDefense>(c)).waveActive).toBe(true);
    s = await state<SDefense>(c);
    expect(s.mode).toBe("playing");
    expect(s.wave).toBe(2);
    expect(c.errors).toEqual([]);
  });

  test("host skips the break (caps / no fill): wave starts without a pause", async ({ page }) => {
    const c = await open(page, "frostline-defense", "&ads=interstitial&adsim=skip");
    await frostlineAtWave1(c);
    await c.frame.locator("#td-wave").click();
    await expect.poll(async () => (await state<SDefense>(c)).wave).toBe(2);
    expect(count(await adLog(page), "ad_pause")).toBe(0);
  });

  test("silent host: break times out, game continues", async ({ page }) => {
    test.setTimeout(40_000);
    const c = await open(page, "frostline-defense", "&ads=interstitial&adsim=silent");
    await frostlineAtWave1(c);
    await c.frame.locator("#td-wave").click();
    expect((await state<SDefense>(c)).wave).toBe(1);
    await expect.poll(async () => (await state<SDefense>(c)).wave, { timeout: 15_000 }).toBe(2);
  });

  test("last-light extra life: granted once even if the host sends it twice; run marked continued", async ({ page }) => {
    const c = await open(page, "last-light", "&ads=interstitial,reward:extra-life&adsim=double");
    await hook(c, "seed", 5);
    await c.frame.locator("#ll-play").click();
    await hook(c, "setAutoWaves", false);
    await hook(c, "setHp", 5);
    await hook(c, "spawnZombie", "brute", 40, 0, false);
    await expect.poll(async () => (await state<SLight>(c)).continued).toBe(true);
    let s = await state<SLight>(c);
    expect(s.over).toBe(false);
    expect(await gameovers(page)).toHaveLength(0); // result is not submitted before the reward resolves
    const log = await adLog(page);
    expect(count(log, "ad_reward_request", "in")).toBe(1);
    expect(count(log, "reward_granted", "out")).toBe(2);
    // second death: no second offer, run ends and is flagged as continued
    await hook(c, "killAll");
    await hook(c, "setHp", 5);
    await hook(c, "spawnZombie", "brute", 40, 0, false);
    await expect.poll(async () => (await gameovers(page)).length).toBe(1);
    expect(count(await adLog(page), "ad_reward_request", "in")).toBe(1);
    const go = (await gameovers(page))[0];
    expect(go?.payload?.stats).toMatchObject({ continued: 1 });
    s = await state<SLight>(c);
    expect(s.over).toBe(true);
    expect(c.errors).toEqual([]);
  });

  test("last-light: dismissed reward → normal game over, nothing granted", async ({ page }) => {
    const c = await open(page, "last-light", "&ads=reward:extra-life&adsim=dismissed");
    await c.frame.locator("#ll-play").click();
    await hook(c, "setAutoWaves", false);
    await hook(c, "setHp", 5);
    await hook(c, "spawnZombie", "brute", 40, 0, false);
    await expect.poll(async () => (await gameovers(page)).length).toBe(1);
    expect((await state<SLight>(c)).continued).toBe(false);
    expect((await gameovers(page))[0]?.payload?.stats).not.toHaveProperty("continued");
  });

  test("last-light: reward unavailable → normal game over", async ({ page }) => {
    const c = await open(page, "last-light", "&ads=reward:extra-life&adsim=unavailable");
    await c.frame.locator("#ll-play").click();
    await hook(c, "setAutoWaves", false);
    await hook(c, "setHp", 5);
    await hook(c, "spawnZombie", "brute", 40, 0, false);
    await expect.poll(async () => (await gameovers(page)).length).toBe(1);
    expect(count(await adLog(page), "ad_pause")).toBe(0);
  });

  test("glacier-dash: continue once after a crash", async ({ page }) => {
    const c = await open(page, "glacier-dash", "&ads=reward:continue&adsim=viewed");
    await c.frame.locator(".bv-overlay.show .bv-btn").click();
    // no input: the runner crashes into the first obstacle
    await expect.poll(async () => (await state<SDash>(c)).continued, { timeout: 20_000 }).toBe(true);
    expect((await state<SDash>(c)).running).toBe(true);
    expect(await gameovers(page)).toHaveLength(0);
    await expect.poll(async () => (await gameovers(page)).length, { timeout: 20_000 }).toBe(1);
    expect((await gameovers(page))[0]?.payload?.stats).toMatchObject({ continued: 1 });
    expect(count(await adLog(page), "ad_reward_request", "in")).toBe(1);
  });

  test("orchard-slash: extra life when the last fruit is missed", async ({ page }) => {
    const c = await open(page, "orchard-slash", "&ads=reward:extra-life&adsim=viewed");
    await c.frame.locator("#os-play").click();
    await hook(c, "setAutoSpawn", false);
    await hook(c, "clear");
    for (let i = 0; i < 3; i++) {
      await hook(c, "dropFruit");
      await page.waitForTimeout(150);
    }
    await expect.poll(async () => (await state<SOrchard>(c)).continued).toBe(true);
    const s = await state<SOrchard>(c);
    expect(s.lives).toBe(1);
    expect(s.over).toBe(false);
    expect(await gameovers(page)).toHaveLength(0);
  });

  test("standalone (no host) requests resolve immediately", async ({ page }) => {
    await page.goto("/games/last-light/index.html");
    await page.waitForFunction(() => "BV" in window);
    const r = await page.evaluate(async () => {
      const bv = (window as unknown as { BV: { requestBreak: (o: object, cb?: (r: unknown) => void) => Promise<unknown>; requestReward: (o: object) => Promise<unknown>; canRequestBreak: () => boolean } }).BV;
      let syncResult: unknown = null;
      void bv.requestBreak({ type: "next", name: "x" }, (x) => (syncResult = x));
      const afterSync = syncResult;
      return { can: bv.canRequestBreak(), afterSync, reward: await bv.requestReward({ name: "extra-life", label: "x" }) };
    });
    expect(r.can).toBe(false);
    expect(r.afterSync).toEqual({ outcome: "skipped" });
    expect(r.reward).toEqual({ granted: false, outcome: "unavailable" });
  });
});
