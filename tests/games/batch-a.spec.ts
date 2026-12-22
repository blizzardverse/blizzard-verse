/**
 * Gameplay tests for first-party games, batch A:
 * frost-2048, glacier-dash, ice-serpent, frost-blocks, drift-rally.
 *
 * Each game is loaded through games/_harness/host.html (sandboxed iframe +
 * postMessage, like the platform), driven with real keyboard / mouse / touch
 * input, played to game over, and restarted. Frost 2048's game-over replay
 * payload is re-simulated with the server-side replay2048().
 */
import { test, expect, type Page, type Frame, type ConsoleMessage } from "@playwright/test";
import { replay2048 } from "../../src/lib/games/replay-2048";

test.use({ baseURL: "http://127.0.0.1:8090", viewport: { width: 1280, height: 720 } });

interface BVMessage {
  bv: number;
  type: string;
  payload?: Record<string, unknown>;
}
interface GameOverPayload {
  score: number;
  durationMs: number;
  stats: Record<string, unknown>;
  replay: { seed: number; moves: string } | null;
}
interface TestApi<T> {
  readonly state: T;
  newGame?: (seed: number) => void;
  move?: (dir: string) => boolean;
  layout?: () => unknown;
  loadBoard?: (cells: number[], pieces: string[]) => void;
  clearTraffic?: () => void;
}
type TestWindow<T> = Window & { __BV_TEST__: TestApi<T> };
type HostWindow = Window & { __messages: BVMessage[]; bvSend: (type: string, payload?: object) => void };

interface Session {
  frame: Frame;
  errors: string[];
}

async function openGame(page: Page, slug: string): Promise<Session> {
  const errors: string[] = [];
  page.on("console", (m: ConsoleMessage) => {
    // The harness page itself has no favicon; ignore that one 404.
    if (m.type() === "error" && !m.location().url.endsWith("/favicon.ico")) errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/games/_harness/host.html?game=${slug}`);
  await expect.poll(() => countMessages(page, "ready")).toBe(1);
  const frame = page.frame({ url: new RegExp(`/games/${slug}/index\\.html$`) });
  if (!frame) throw new Error(`game frame for ${slug} not found`);
  await frame.waitForFunction(() => "__BV_TEST__" in window);
  return { frame, errors };
}

async function messages(page: Page, type: string): Promise<BVMessage[]> {
  return page.evaluate((t) => (window as unknown as HostWindow).__messages.filter((m) => m.type === t), type);
}
async function countMessages(page: Page, type: string): Promise<number> {
  return (await messages(page, type)).length;
}
async function lastGameOver(page: Page): Promise<GameOverPayload> {
  const list = await messages(page, "gameover");
  const last = list[list.length - 1];
  if (!last || !last.payload) throw new Error("no gameover message");
  return last.payload as unknown as GameOverPayload;
}

async function state<T>(frame: Frame): Promise<T> {
  return frame.evaluate(() => (window as unknown as TestWindow<unknown>).__BV_TEST__.state) as Promise<T>;
}
async function hostRestart(page: Page): Promise<void> {
  await page.click("#restart");
  // postMessage delivery is async; give the frame a moment to handle it.
  await page.waitForTimeout(250);
}
function noErrors(s: Session): void {
  expect(s.errors, `console errors: ${s.errors.join("\n")}`).toEqual([]);
}

/** Real touch drag through CDP (Playwright's touchscreen API only taps). */
async function touchDrag(page: Page, from: [number, number], to: [number, number], holdMs = 0): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const pt = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt(from[0], from[1]) });
  const steps = 6;
  for (let i = 1; i <= steps; i++) {
    const x = from[0] + ((to[0] - from[0]) * i) / steps;
    const y = from[1] + ((to[1] - from[1]) * i) / steps;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(x, y) });
  }
  if (holdMs) await page.waitForTimeout(holdMs);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

/* ------------------------------------------------------------------ */

interface S2048 { board: number[]; score: number; over: boolean; seed: number; moves: string; maxTile: number }

test.describe("frost-2048", () => {
  test("keyboard play, game over with verifiable replay, restart", async ({ page }) => {
    const s = await openGame(page, "frost-2048");
    const { frame } = s;
    await frame.locator("#game").click({ position: { x: 100, y: 300 } });
    await frame.evaluate(() => (window as unknown as TestWindow<S2048>).__BV_TEST__.newGame!(12345));
    let st = await state<S2048>(frame);
    expect(st.board).toEqual([0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 2]);

    // "Right" changes nothing on this board: it must not be recorded.
    await page.keyboard.press("ArrowRight");
    expect((await state<S2048>(frame)).moves).toBe("");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("w");
    st = await state<S2048>(frame);
    expect(st.moves).toBe("LU");
    expect(st.board.filter((v) => v > 0).length).toBeGreaterThanOrEqual(3);
    await expect.poll(() => countMessages(page, "save")).toBeGreaterThan(0);

    // Restarting mid-game must not submit a score.
    await hostRestart(page);
    st = await state<S2048>(frame);
    expect(st.moves).toBe("");
    expect(st.score).toBe(0);
    expect(await countMessages(page, "gameover")).toBe(0);

    // Play to game over with real key presses (random directions).
    await frame.locator("#game").focus();
    const keys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
    for (let i = 0; i < 6000; i++) {
      await page.keyboard.press(keys[Math.floor(Math.random() * 4)] ?? "ArrowLeft");
      if (i % 25 === 0 && (await state<S2048>(frame)).over) break;
    }
    st = await state<S2048>(frame);
    expect(st.over).toBe(true);
    await expect.poll(() => countMessages(page, "gameover")).toBe(1);
    const go = await lastGameOver(page);
    expect(go.score).toBe(st.score);
    expect(go.replay).not.toBeNull();
    expect(go.replay?.moves).toBe(st.moves);
    expect(go.replay?.seed).toBe(st.seed);
    expect(go.stats.maxTile).toBe(st.maxTile);

    // Server-side replay reproduces the exact result.
    const res = replay2048(go.replay?.seed ?? -1, go.replay?.moves ?? "");
    expect(res).toEqual({ ok: true, score: go.score, maxTile: st.maxTile, over: true });

    // Game-over card, then restart from its button.
    await expect(frame.locator(".bv-overlay.show .bv-btn")).toBeVisible();
    await frame.locator(".bv-overlay.show .bv-btn").click();
    st = await state<S2048>(frame);
    expect(st.over).toBe(false);
    expect(st.moves).toBe("");
    noErrors(s);
  });

  test("hook-driven random games replay identically on the server", async ({ page }) => {
    const s = await openGame(page, "frost-2048");
    for (const seed of [1, 99, 4242]) {
      const before = await countMessages(page, "gameover");
      await s.frame.evaluate((sd) => {
        const t = (window as unknown as TestWindow<S2048>).__BV_TEST__;
        t.newGame!(sd);
        const dirs = ["U", "D", "L", "R"];
        for (let i = 0; i < 100000 && !t.state.over; i++) t.move!(dirs[Math.floor(Math.random() * 4)] ?? "L");
      }, seed);
      await expect.poll(() => countMessages(page, "gameover")).toBe(before + 1);
      const go = await lastGameOver(page);
      expect(go.replay?.seed).toBe(seed);
      const res = replay2048(seed, go.replay?.moves ?? "");
      expect(res.ok).toBe(true);
      expect(res.over).toBe(true);
      expect(res.score).toBe(go.score);
    }
    noErrors(s);
  });
});

/* ------------------------------------------------------------------ */

interface SDash { mode: string; over: boolean; running: boolean; score: number; meters: number; y: number; sliding: boolean; speed: number }

test.describe("glacier-dash", () => {
  test("jump, slide, crash to game over, restart", async ({ page }) => {
    const s = await openGame(page, "glacier-dash");
    const { frame } = s;
    expect((await state<SDash>(frame)).mode).toBe("start");
    await frame.locator(".bv-overlay.show .bv-btn").click();
    await expect.poll(async () => (await state<SDash>(frame)).running).toBe(true);

    await page.keyboard.down("Space");
    await expect.poll(async () => (await state<SDash>(frame)).y, { timeout: 2000 }).toBeGreaterThan(20);
    await page.keyboard.up("Space");
    await expect.poll(async () => (await state<SDash>(frame)).y, { timeout: 3000 }).toBe(0);

    await page.keyboard.down("ArrowDown");
    await expect.poll(async () => (await state<SDash>(frame)).sliding, { timeout: 2000 }).toBe(true);
    await page.keyboard.up("ArrowDown");
    await expect.poll(async () => (await state<SDash>(frame)).sliding, { timeout: 2000 }).toBe(false);

    // Idle runner eventually hits an obstacle.
    await expect.poll(() => countMessages(page, "gameover"), { timeout: 30_000 }).toBe(1);
    const go = await lastGameOver(page);
    const st = await state<SDash>(frame);
    expect(st.over).toBe(true);
    expect(go.score).toBe(st.score);
    expect(go.score).toBeGreaterThan(0);
    expect(go.durationMs).toBeGreaterThan(500);
    expect(await countMessages(page, "score")).toBeGreaterThan(0);

    // Game-over card, Enter restarts.
    await expect(frame.locator(".bv-overlay.show .bv-btn")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await state<SDash>(frame)).running).toBe(true);
    expect((await state<SDash>(frame)).meters).toBeLessThan(5);

    // Host restart mid-run starts a fresh run without submitting.
    await page.waitForTimeout(800);
    await hostRestart(page);
    const st2 = await state<SDash>(frame);
    expect(st2.running).toBe(true);
    expect(st2.meters).toBeLessThan(3);
    expect(await countMessages(page, "gameover")).toBe(1);

    // Host pause freezes the run.
    await page.click("#pause");
    const m1 = (await state<SDash>(frame)).meters;
    await page.waitForTimeout(400);
    expect((await state<SDash>(frame)).meters).toBe(m1);
    await page.click("#resume");
    noErrors(s);
  });
});

/* ------------------------------------------------------------------ */

interface SSnake { mode: string; running: boolean; over: boolean; score: number; length: number; dir: string; snake: { x: number; y: number }[] }

test.describe("touch games", () => {
  test.use({ hasTouch: true });

  test("ice-serpent: d-pad taps, keyboard turns, wall crash, restart", async ({ page }) => {
    const s = await openGame(page, "ice-serpent");
    const { frame } = s;
    await frame.locator(".bv-overlay.show .bv-btn").tap();
    await expect.poll(async () => (await state<SSnake>(frame)).running).toBe(true);
    await expect(frame.locator(".bv-dpad")).toBeVisible();

    await frame.locator(".bv-dpad .up").tap();
    expect((await state<SSnake>(frame)).dir).toBe("U");
    // The serpent actually travels upward.
    const y0 = (await state<SSnake>(frame)).snake[0]?.y ?? 0;
    await expect.poll(async () => (await state<SSnake>(frame)).snake[0]?.y ?? 99, { timeout: 3000 }).toBeLessThan(y0);

    await page.keyboard.press("ArrowLeft");
    expect((await state<SSnake>(frame)).dir).toBe("L");
    // Reversing into yourself is ignored.
    await page.keyboard.press("ArrowRight");
    expect((await state<SSnake>(frame)).dir).toBe("L");

    await expect.poll(() => countMessages(page, "gameover"), { timeout: 15_000 }).toBe(1);
    const go = await lastGameOver(page);
    expect(go.stats.cause).toBe("wall");
    expect(go.score).toBe((await state<SSnake>(frame)).score);

    await expect(frame.locator(".bv-overlay.show .bv-btn")).toBeVisible();
    await hostRestart(page);
    const st = await state<SSnake>(frame);
    expect(st.running).toBe(true);
    expect(st.length).toBe(4);
    expect(st.score).toBe(0);
    await expect(frame.locator(".bv-overlay.show")).toHaveCount(0);
    noErrors(s);
  });

  test("frost-2048: swipe gesture moves tiles", async ({ page }) => {
    const s = await openGame(page, "frost-2048");
    await s.frame.evaluate(() => (window as unknown as TestWindow<S2048>).__BV_TEST__.newGame!(12345));
    await touchDrag(page, [700, 300], [520, 300]);
    await expect.poll(async () => (await state<S2048>(s.frame)).moves).toBe("L");
    await touchDrag(page, [640, 360], [640, 180]);
    await expect.poll(async () => (await state<S2048>(s.frame)).moves).toBe("LU");
    noErrors(s);
  });

  test("drift-rally: keyboard + touch steering, barrier crash, restart", async ({ page }) => {
    const s = await openGame(page, "drift-rally");
    const { frame } = s;
    await frame.locator(".bv-overlay.show .bv-btn").click();
    await expect.poll(async () => (await state<SRally>(frame)).running).toBe(true);
    await frame.evaluate(() => (window as unknown as TestWindow<SRally>).__BV_TEST__.clearTraffic!());

    let st = await state<SRally>(frame);
    const d0 = st.distance;
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(300);
    await page.keyboard.up("ArrowRight");
    const afterRight = await state<SRally>(frame);
    expect(afterRight.off).toBeGreaterThan(st.off + 15);
    expect(afterRight.distance).toBeGreaterThan(d0);

    await page.keyboard.down("ArrowLeft");
    await page.waitForTimeout(300);
    await page.keyboard.up("ArrowLeft");
    const afterLeft = await state<SRally>(frame);
    expect(afterLeft.off).toBeLessThan(afterRight.off - 15);

    const v0 = (await state<SRally>(frame)).speed;
    await page.keyboard.down("ArrowUp");
    await page.waitForTimeout(700);
    await page.keyboard.up("ArrowUp");
    expect((await state<SRally>(frame)).speed).toBeGreaterThan(v0 + 50);

    // Touch: hold the right half of the screen to steer right.
    st = await state<SRally>(frame);
    await touchDrag(page, [1100, 300], [1102, 302], 300);
    expect((await state<SRally>(frame)).off).toBeGreaterThan(st.off + 15);

    // Steer into the ice barrier.
    await page.keyboard.down("ArrowLeft");
    await expect.poll(() => countMessages(page, "gameover"), { timeout: 10_000 }).toBe(1);
    await page.keyboard.up("ArrowLeft");
    const go = await lastGameOver(page);
    expect(go.stats.cause).toBe("barrier");
    expect(go.score).toBeGreaterThan(0);
    expect(go.score).toBe((await state<SRally>(frame)).score);

    await expect(frame.locator(".bv-overlay.show .bv-btn")).toBeVisible();
    await frame.locator(".bv-overlay.show .bv-btn").click();
    st = await state<SRally>(frame);
    expect(st.running).toBe(true);
    expect(st.distance).toBeLessThan(200);
    await hostRestart(page);
    expect((await state<SRally>(frame)).distance).toBeLessThan(100);
    expect(await countMessages(page, "gameover")).toBe(1);
    noErrors(s);
  });
});

interface SRally { mode: string; running: boolean; over: boolean; score: number; distance: number; speed: number; off: number }

/* ------------------------------------------------------------------ */

interface SBlocks { board: number[]; pieces: (string | null)[]; score: number; over: boolean; selected: number; ghost: { r: number; c: number } | null; placed: number }
interface BlocksLayout { bx: number; by: number; cell: number; slots: { x: number; y: number; w: number; h: number }[] }

test.describe("frost-blocks", () => {
  test("keyboard placement, mouse drag-and-drop, line clear to game over, restart", async ({ page }) => {
    const s = await openGame(page, "frost-blocks");
    const { frame } = s;
    await frame.locator("#game").click({ position: { x: 5, y: 5 } });
    await frame.evaluate(() => (window as unknown as TestWindow<SBlocks>).__BV_TEST__.newGame!(7));

    // Keyboard: pick piece 1, nudge it, place it.
    await page.keyboard.press("1");
    let st = await state<SBlocks>(frame);
    expect(st.selected).toBe(0);
    expect(st.ghost).not.toBeNull();
    const g0 = st.ghost ?? { r: 0, c: 0 };
    await page.keyboard.press("ArrowLeft");
    st = await state<SBlocks>(frame);
    expect(st.ghost?.c).toBe(Math.max(0, g0.c - 1));
    await page.keyboard.press("Enter");
    st = await state<SBlocks>(frame);
    expect(st.placed).toBe(1);
    expect(st.pieces[0]).toBeNull();
    expect(st.score).toBeGreaterThan(0);
    expect(st.board.reduce((a, b) => a + b, 0)).toBe(st.score);

    // Mouse: drag piece 2 from the tray onto an empty board.
    await frame.evaluate(() => (window as unknown as TestWindow<SBlocks>).__BV_TEST__.newGame!(7));
    const lay = await frame.evaluate(() => (window as unknown as TestWindow<SBlocks>).__BV_TEST__.layout!()) as BlocksLayout;
    const slot = lay.slots[1];
    if (!slot) throw new Error("no slot");
    const frameBox = await page.locator("#frame").boundingBox();
    const ox = frameBox?.x ?? 0, oy = frameBox?.y ?? 0;
    await page.mouse.move(ox + slot.x + slot.w / 2, oy + slot.y + slot.h / 2);
    await page.mouse.down();
    await page.mouse.move(ox + lay.bx + lay.cell * 4, oy + lay.by + lay.cell * 4, { steps: 12 });
    await page.mouse.up();
    st = await state<SBlocks>(frame);
    expect(st.placed).toBe(1);
    expect(st.pieces[1]).toBeNull();
    expect(st.board.some((v) => v === 1)).toBe(true);

    // Board with one hole per row/column on the diagonal: no line is full.
    // Steering the mono piece to (0,0) completes row 0 and column 0; after the
    // clear no 3x3 gap exists, so neither 3x3 piece fits -> game over.
    const cells = new Array<number>(64).fill(1);
    for (let i = 0; i < 8; i++) cells[i * 9] = 0;
    await frame.evaluate((c) => (window as unknown as TestWindow<SBlocks>).__BV_TEST__.loadBoard!(c, ["mono", "o3", "o3"]), cells);
    await page.keyboard.press("1");
    expect((await state<SBlocks>(frame)).ghost).toEqual({ r: 3, c: 3 });
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("ArrowLeft");
    }
    expect((await state<SBlocks>(frame)).ghost).toEqual({ r: 0, c: 0 });
    await page.keyboard.press("Enter");
    st = await state<SBlocks>(frame);
    expect(st.over).toBe(true);
    expect(st.score).toBe(1 + 40);
    expect(st.board.reduce((a, b) => a + b, 0)).toBe(56 + 1 - 15);
    await expect.poll(() => countMessages(page, "gameover")).toBe(1);
    expect((await lastGameOver(page)).score).toBe(41);
    await expect.poll(() => messages(page, "achievement").then((m) => m.map((x) => x.payload?.id))).toContain("first-clear");

    await expect(frame.locator(".bv-overlay.show .bv-btn")).toBeVisible();
    await hostRestart(page);
    st = await state<SBlocks>(frame);
    expect(st.over).toBe(false);
    expect(st.score).toBe(0);
    expect(st.board.every((v) => v === 0)).toBe(true);
    expect(st.pieces.every((p) => typeof p === "string")).toBe(true);
    noErrors(s);
  });
});

/* ------------------------------------------------------------------ */

test.describe("sdk wiring", () => {
  for (const slug of ["frost-2048", "glacier-dash", "ice-serpent", "frost-blocks", "drift-rally"]) {
    test(`${slug}: ready caps, mute from host`, async ({ page }) => {
      const s = await openGame(page, slug);
      const ready = (await messages(page, "ready"))[0];
      expect(ready?.payload).toEqual({ restart: true, mute: true, save: true });
      await page.click("#mute");
      await expect(s.frame.locator(".bv-icon").first()).toHaveAttribute("aria-label", /Unmute/);
      await page.click("#mute");
      await expect(s.frame.locator(".bv-icon").first()).toHaveAttribute("aria-label", /^Mute/);
      noErrors(s);
    });
  }
});
