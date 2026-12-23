/**
 * The SDK for uploaded packages (games/_sdk/bv-sdk.js), exercised with the sample package inside
 * the strict sandbox and the fake ad simulator of games/_harness/host.html.
 */
import { expect, test, type Frame, type Page } from "@playwright/test";

interface Message { type: string; payload?: Record<string, unknown> }
interface AdLog { dir: "in" | "out"; type: string; payload?: Record<string, unknown> }
interface SnowTap { mode: string; round: number; missed: number; score: number; continued: boolean }
type HostWindow = Window & { __messages: Message[]; __adLog: AdLog[]; bvSend(type: string, payload?: object): void };
type GameWindow = Window & { __BV_TEST__: { state: SnowTap; finishRound(): void; miss(): void } };

async function open(page: Page, query = ""): Promise<Frame> {
  await page.goto(`/games/_harness/host.html?game=snow-tap${query}`);
  await expect.poll(async () => (await messages(page, "ready")).length).toBe(1);
  const f = page.frames().find((x) => x.url().includes("/games/snow-tap/"));
  if (!f) throw new Error("no game frame");
  return f;
}
const messages = (page: Page, type: string) => page.evaluate((t) => (window as unknown as HostWindow).__messages.filter((m) => m.type === t), type);
const adLog = (page: Page) => page.evaluate(() => (window as unknown as HostWindow).__adLog.map((e) => e.type));
const state = (f: Frame) => f.evaluate(() => (window as unknown as GameWindow).__BV_TEST__.state);
const finishRound = (f: Frame) => f.evaluate(() => (window as unknown as GameWindow).__BV_TEST__.finishRound());
const melt = (f: Frame, n: number) => f.evaluate((k) => { for (let i = 0; i < k; i++) (window as unknown as GameWindow).__BV_TEST__.miss(); }, n);
const play = (f: Frame) => f.locator("#go").click();

test("without ads from the host the game never asks for one", async ({ page }) => {
  const f = await open(page);
  await play(f);
  await finishRound(f);
  expect(await state(f)).toMatchObject({ mode: "play", round: 2, score: 100 });
  await melt(f, 3);
  await expect.poll(async () => (await messages(page, "gameover")).length).toBe(1);
  expect((await messages(page, "gameover"))[0]?.payload).toMatchObject({ score: 100, stats: { rounds: 2 } });
  expect(await adLog(page)).toEqual([]);
  expect((await messages(page, "achievement"))[0]?.payload).toEqual({ id: "round-1" });
});

test("a break between rounds pauses the game and then goes on", async ({ page }) => {
  const f = await open(page, "&ads=interstitial&adsim=shown");
  await play(f);
  await finishRound(f);
  expect((await state(f)).mode).toBe("between");
  await expect.poll(() => adLog(page)).toEqual(["ad_break_request", "ad_pause", "ad_resume", "ad_break_done"]);
  await expect.poll(async () => (await state(f)).round).toBe(2);
});

test("a host that never answers does not stop the game", async ({ page }) => {
  const f = await open(page, "&ads=interstitial&adsim=silent");
  await play(f);
  await finishRound(f);
  expect((await state(f)).round).toBe(1);
  await expect.poll(async () => (await state(f)).round, { timeout: 15_000 }).toBe(2);
});

test("a reward counts once, even when the host sends it twice", async ({ page }) => {
  const f = await open(page, "&ads=reward:extra-life&adsim=double");
  await play(f);
  await melt(f, 3);
  await expect.poll(async () => (await state(f)).continued).toBe(true);
  expect(await messages(page, "gameover")).toHaveLength(0);
  await melt(f, 1);
  await expect.poll(async () => (await messages(page, "gameover")).length).toBe(1);
  expect((await messages(page, "gameover"))[0]?.payload).toMatchObject({ stats: { continued: 1 } });
  expect((await adLog(page)).filter((t) => t === "ad_reward_request")).toHaveLength(1);
});

for (const outcome of ["dismissed", "unavailable"]) {
  test(`a reward that is ${outcome} ends the run`, async ({ page }) => {
    const f = await open(page, `&ads=reward:extra-life&adsim=${outcome}`);
    await play(f);
    await melt(f, 3);
    await expect.poll(async () => (await messages(page, "gameover")).length).toBe(1);
    expect((await state(f)).continued).toBe(false);
  });
}

test("progress is kept by the host and pause, resume and restart work", async ({ page }) => {
  const f = await open(page);
  await play(f);
  await finishRound(f);
  await page.evaluate(() => (window as unknown as HostWindow).bvSend("pause"));
  await expect.poll(async () => (await state(f)).mode).toBe("paused");
  await page.evaluate(() => (window as unknown as HostWindow).bvSend("resume"));
  await expect.poll(async () => (await state(f)).mode).toBe("play");
  await melt(f, 3);
  await expect.poll(async () => (await messages(page, "save")).length).toBeGreaterThan(0);
  await page.evaluate(() => (window as unknown as HostWindow).bvSend("restart"));
  await expect.poll(async () => (await state(f)).score).toBe(0);
  await page.reload();
  await expect(page.frameLocator("iframe").locator("#info")).toHaveText("Best 100");
});

test("opened on its own, ad requests answer at once", async ({ page }) => {
  await page.goto("/games/snow-tap/index.html");
  const r = await page.evaluate(async () => {
    const bv = (window as unknown as { BV: { requestBreak(o: object, cb?: (r: unknown) => void): Promise<unknown>; requestReward(o: object): Promise<unknown>; canRequestBreak(): boolean } }).BV;
    let now: unknown = null;
    void bv.requestBreak({ type: "next", name: "x" }, (x) => (now = x));
    return { can: bv.canRequestBreak(), now, reward: await bv.requestReward({ name: "extra-life", label: "x" }) };
  });
  expect(r).toEqual({ can: false, now: { outcome: "skipped" }, reward: { granted: false, outcome: "unavailable" } });
});
