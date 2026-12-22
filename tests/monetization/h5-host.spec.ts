/**
 * Host-side H5 Games Ads in a real browser, with Google's script replaced by a
 * local stub through route interception (TEST ONLY). The fixture page mounts the
 * real modules from src/lib/monetization around a real sandboxed game.
 *
 * Run: PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers pnpm exec playwright test -c tests/monetization/playwright.monetization.config.ts
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, type Page, type Frame } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const STUB = readFileSync(path.join(here, "fixture/adsbygoogle-stub.js"), "utf8");
const GOOGLE = /^https:\/\/pagead2\.googlesyndication\.com\//;
const PUB = "ca-pub-1234567890123456";

interface Fixture {
  status: string;
  events: string[];
  sent: { type: string; payload: Record<string, unknown> }[];
  gameovers: Record<string, unknown>[];
}
type TestWindow = Window & { __BV_TEST__: Record<string, unknown> & { state: unknown } };

async function setup(page: Page, opts: { block?: boolean } = {}) {
  const requests: string[] = [];
  await page.route(GOOGLE, async (route) => {
    requests.push(route.request().url());
    if (opts.block) return route.abort("blockedbyclient"); // simulated ad blocker
    return route.fulfill({ status: 200, contentType: "text/javascript", body: STUB });
  });
  return requests;
}
async function open(page: Page, query: string, slug: string): Promise<Frame> {
  await page.goto(`/tests/monetization/fixture/host.html?game=${slug}&${query}`);
  const f = await expect
    .poll(() => page.frames().find((fr) => fr.url().includes(`/games/${slug}/index.html`)) ?? null)
    .not.toBeNull()
    .then(() => page.frames().find((fr) => fr.url().includes(`/games/${slug}/index.html`)));
  if (!f) throw new Error("no frame");
  await f.waitForFunction(() => "__BV_TEST__" in window);
  await expect.poll(() => fx(page).then((x) => x.sent.some((s) => s.type === "init"))).toBe(true);
  return f;
}
function fx(page: Page): Promise<Fixture> {
  return page.evaluate(() => (window as unknown as { __fixture: Fixture }).__fixture);
}
function state<T>(f: Frame): Promise<T> {
  return f.evaluate(() => (window as unknown as TestWindow).__BV_TEST__.state) as Promise<T>;
}
function hook(f: Frame, name: string, ...args: unknown[]) {
  return f.evaluate(([n, a]) => ((window as unknown as TestWindow).__BV_TEST__[n as string] as (...x: unknown[]) => unknown)(...(a as unknown[])), [name, args] as const);
}
const enabled = `pub=${PUB}&ads=enabled&h5=enabled&consent=personalized`;

interface SDefense { mode: string; wave: number; waveActive: boolean }
interface SLight { over: boolean; continued: boolean; hp: number }

test("interstitial: adBreak next → beforeAd pauses the game → afterAd/adBreakDone resumes → next wave", async ({ page }) => {
  const requests = await setup(page);
  const f = await open(page, `${enabled}&interstitial=1&stub=viewed`, "frostline-defense");
  expect((await fx(page)).status).toBe("loaded");
  expect(requests).toHaveLength(1); // single loader
  await f.locator("#td-play").click();
  await hook(f, "setWave", 1);
  await f.locator("#td-wave").click();
  await expect.poll(async () => (await state<SDefense>(f)).mode).toBe("paused");
  expect((await state<SDefense>(f)).wave).toBe(1);
  await expect.poll(async () => (await state<SDefense>(f)).waveActive).toBe(true);
  const s = await state<SDefense>(f);
  expect(s.mode).toBe("playing");
  expect(s.wave).toBe(2);
  const x = await fx(page);
  expect(x.sent.map((m) => m.type)).toEqual(expect.arrayContaining(["ad_pause", "ad_resume", "ad_break_done"]));
  expect(x.sent.find((m) => m.type === "ad_break_done")?.payload.outcome).toBe("shown");
  expect(x.events).toEqual(["ad_requested", "ad_completed"]);
  const calls = await page.evaluate(() => (window as unknown as { __stubCalls: string[] }).__stubCalls);
  expect(calls).toContain("adBreak:next:wave-2");
});

test("interstitial no-fill: adBreakDone(notReady) → game continues without pausing", async ({ page }) => {
  await setup(page);
  const f = await open(page, `${enabled}&interstitial=1&stub=nofill`, "frostline-defense");
  await f.locator("#td-play").click();
  await hook(f, "setWave", 1);
  await f.locator("#td-wave").click();
  await expect.poll(async () => (await state<SDefense>(f)).wave).toBe(2);
  const x = await fx(page);
  expect(x.sent.some((m) => m.type === "ad_pause")).toBe(false);
  expect(x.sent.find((m) => m.type === "ad_break_done")?.payload.outcome).toBe("unavailable");
  expect(x.events).toEqual(["ad_requested", "ad_unavailable"]);
});

async function dieInLastLight(f: Frame) {
  await f.locator("#ll-play").click();
  await hook(f, "setAutoWaves", false);
  await hook(f, "setHp", 5);
  await hook(f, "spawnZombie", "brute", 40, 0, false);
}

test("reward: our prompt → accept → showAdFn → adViewed → extra life granted once", async ({ page }) => {
  await setup(page);
  const f = await open(page, `${enabled}&reward=extra-life&stub=viewed`, "last-light");
  await dieInLastLight(f);
  await expect(page.locator("#prompt")).toBeVisible();
  await expect(page.locator("#prompt-label")).toHaveText("Get an extra life");
  await page.locator("#watch").click();
  await expect.poll(async () => (await state<SLight>(f)).continued).toBe(true);
  expect((await state<SLight>(f)).over).toBe(false);
  const x = await fx(page);
  expect(x.sent.filter((m) => m.type === "reward_granted")).toHaveLength(1);
  expect(x.events).toEqual(["ad_requested", "ad_reward_prompt", "ad_reward_accepted", "ad_reward_completed"]);
  expect(x.gameovers).toHaveLength(0);
});

test("reward declined in our prompt → no ad shown, normal game over", async ({ page }) => {
  await setup(page);
  const f = await open(page, `${enabled}&reward=extra-life&stub=viewed`, "last-light");
  await dieInLastLight(f);
  await page.locator("#nothanks").click();
  await expect.poll(async () => (await fx(page)).gameovers.length).toBe(1);
  expect((await state<SLight>(f)).continued).toBe(false);
  const calls = await page.evaluate(() => (window as unknown as { __stubCalls: string[] }).__stubCalls);
  expect(calls.filter((c) => c.startsWith("adBreak:reward"))).toHaveLength(1); // beforeReward only; showAdFn never called
  expect((await fx(page)).sent.some((m) => m.type === "ad_pause")).toBe(false);
});

test("reward ad dismissed before the end → no reward, normal game over", async ({ page }) => {
  await setup(page);
  const f = await open(page, `${enabled}&reward=extra-life&stub=dismissed`, "last-light");
  await dieInLastLight(f);
  await page.locator("#watch").click();
  await expect.poll(async () => (await fx(page)).gameovers.length).toBe(1);
  expect((await state<SLight>(f)).continued).toBe(false);
  expect((await fx(page)).sent.some((m) => m.type === "reward_dismissed")).toBe(true);
  expect((await fx(page)).gameovers[0]?.stats).not.toHaveProperty("continued");
});

for (const c of [
  { name: "ads disabled", query: `pub=${PUB}&ads=disabled&h5=disabled&consent=personalized` },
  { name: "missing publisher id", query: `ads=enabled&h5=enabled&consent=personalized` },
  { name: "no ads consent (opt-in)", query: `pub=${PUB}&ads=enabled&h5=enabled` },
  { name: "awaiting approval", query: `pub=${PUB}&ads=awaiting_approval&h5=awaiting_approval&consent=personalized` },
]) {
  test(`no Google request and no ad capabilities when ${c.name}`, async ({ page }) => {
    const requests = await setup(page);
    const f = await open(page, `${c.query}&interstitial=1&reward=extra-life`, "frostline-defense");
    expect(requests).toHaveLength(0);
    expect((await fx(page)).status).toBe("off");
    expect((await fx(page)).sent.find((m) => m.type === "init")?.payload).not.toHaveProperty("ads");
    await f.locator("#td-play").click();
    await hook(f, "setWave", 1);
    await f.locator("#td-wave").click();
    expect((await state<SDefense>(f)).wave).toBe(2); // gameplay unaffected
  });
}

test("ad blocker: script request aborted → status blocked, game plays normally", async ({ page }) => {
  const requests = await setup(page, { block: true });
  const f = await open(page, `${enabled}&interstitial=1&reward=extra-life`, "last-light");
  expect(requests).toHaveLength(1);
  expect((await fx(page)).status).toBe("blocked");
  expect((await fx(page)).sent.find((m) => m.type === "init")?.payload).not.toHaveProperty("ads");
  await dieInLastLight(f);
  await expect.poll(async () => (await fx(page)).gameovers.length).toBe(1);
});
