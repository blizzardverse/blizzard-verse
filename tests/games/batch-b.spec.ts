/**
 * Gameplay tests for BlizzardVerse first-party games, batch B:
 * frostbite-sweeper, frostline-defense, orchard-slash, crystal-cascade, last-light.
 *
 * Each game is loaded through games/_harness/host.html (sandboxed iframe +
 * postMessage, like the platform). Tests drive the real game with real
 * mouse / keyboard / touch input and read state through window.__BV_TEST__
 * inside the game frame. Hooks are only used to make boards/spawns
 * deterministic or to fast-forward long simulations.
 *
 * Run: npx playwright test -c tests/games/playwright.games-b.config.ts
 */
import { test, expect, type Page, type Frame, type CDPSession } from "@playwright/test";

interface BVMessage {
  bv: number;
  type: string;
  payload?: Record<string, unknown>;
}
interface GameOverPayload {
  score: number;
  durationMs: number;
  stats: Record<string, unknown>;
  replay: unknown;
}
interface GameOverMessage {
  type: "gameover";
  payload: GameOverPayload;
}
type Hook = (...args: unknown[]) => unknown;
interface TestApi {
  readonly state: unknown;
  [hook: string]: unknown;
}
type TestWindow = Window & { __BV_TEST__: TestApi };
type HostWindow = Window & { __messages: BVMessage[]; bvSend: (type: string, payload?: object) => void };

/** Points / cells returned by the game hooks. */
interface Pt { x: number; y: number }
interface RC { r: number; c: number }
interface SweeperCell { mine: boolean; adj: number; open: boolean; flag: boolean }

/** __BV_TEST__.state snapshots, one per game. */
interface SSweeper {
  mode: string; difficulty: string | null; rows: number; cols: number; mines: number; placed: boolean;
  revealed: number; flags: number; flagMode: boolean; over: boolean; won: boolean; elapsed: number;
  cursor: RC; rotated: boolean; score: number;
}
interface SDefense {
  mode: string; gold: number; lives: number; wave: number; waveActive: boolean; enemies: number; queued: number;
  score: number; kills: number; speed: number; placing: string | null;
  selected: { x: number; y: number; level: number } | null;
  towers: { type: string; x: number; y: number; level: number }[];
  over: boolean; victory: boolean; rotated: boolean;
}
interface SOrchard {
  mode: string; score: number; lives: number; over: boolean; sliced: number; bestCombo: number;
  items: { id: number; x: number; y: number; r: number; bomb: boolean; kind: string }[];
}
interface SCascade {
  mode: string; score: number; moves: number; phase: string; over: boolean; cascade: number;
  selected: RC | null; cursor: RC; board: number[][]; specials: string[][]; hasMoves: boolean;
}
interface SLight {
  mode: string; hp: number; x: number; y: number; angle: number; score: number; wave: number; zombies: number;
  kills: number; mag: number; reserve: number; reloading: boolean; over: boolean; pickups: number; shots: number;
}

interface Ctx {
  page: Page;
  frame: Frame;
  /** iframe offset inside the host page */
  off: Pt;
  errors: string[];
}

async function openGame(page: Page, slug: string): Promise<Ctx> {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !/favicon/i.test(m.text())) errors.push(`[console] ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`[pageerror] ${e.message}`));
  await page.goto(`/games/_harness/host.html?game=${slug}`);
  await expect.poll(async () => (await messages(page)).some((m) => m.type === "ready")).toBe(true);
  const ready = (await messages(page)).find((m) => m.type === "ready");
  expect(ready?.payload).toEqual({ restart: true, mute: true, save: true });
  const frame = page.frames().find((f) => f.url().includes(`/games/${slug}/index.html`));
  if (!frame) throw new Error(`game frame for ${slug} not found`);
  const box = await page.locator("#frame").boundingBox();
  if (!box) throw new Error("iframe has no bounding box");
  await frame.waitForFunction(() => "__BV_TEST__" in window);
  return { page, frame, off: { x: box.x, y: box.y }, errors };
}

function messages(page: Page): Promise<BVMessage[]> {
  return page.evaluate(() => (window as unknown as HostWindow).__messages);
}
async function gameovers(page: Page): Promise<GameOverMessage[]> {
  return (await messages(page))
    .filter((m) => m.type === "gameover")
    .map((m) => ({ type: "gameover", payload: m.payload as unknown as GameOverPayload }));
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
/** Convert iframe-relative CSS coordinates to host-page coordinates. */
function P(c: Ctx, p: Pt): Pt {
  return { x: c.off.x + p.x, y: c.off.y + p.y };
}
async function click(c: Ctx, p: Pt, opts?: { button?: "left" | "right" | "middle" }) {
  const q = P(c, p);
  await c.page.mouse.click(q.x, q.y, opts);
}
async function expectGameOver(c: Ctx, count = 1): Promise<GameOverMessage> {
  await expect.poll(async () => (await gameovers(c.page)).length).toBeGreaterThanOrEqual(count);
  const go = (await gameovers(c.page))[count - 1];
  if (!go) throw new Error("expected a gameover message");
  expect(typeof go.payload.score).toBe("number");
  expect(typeof go.payload.durationMs).toBe("number");
  expect(go.payload.stats).toBeTruthy();
  return go;
}
async function hostRestart(c: Ctx) {
  await c.page.click("#restart");
}
async function cdpTouch(c: Ctx): Promise<CDPSession> {
  return c.page.context().newCDPSession(c.page);
}
type TP = { x: number; y: number; id?: number };
async function touch(cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", pts: TP[]) {
  await cdp.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: p.id ?? i, radiusX: 4, radiusY: 4, force: 1 })),
  });
}
function noErrors(c: Ctx) {
  expect(c.errors, c.errors.join("\n")).toEqual([]);
}

// ---------------------------------------------------------------- sweeper
test.describe("frostbite-sweeper", () => {
  test("mouse + keyboard: safe first click, flood, flags, chord, win, restart", async ({ page }) => {
    const c = await openGame(page, "frostbite-sweeper");
    await hook(c, "seed", 12345);
    await c.frame.locator("#sw-beginner").click();
    let s = await state<SSweeper>(c);
    expect(s.mode).toBe("playing");
    expect(s.difficulty).toBe("beginner");
    expect(s.placed).toBe(false);

    // First click is always safe and opens a zero area
    await click(c, await hook<Pt>(c, "cellCenter", 4, 4));
    s = await state<SSweeper>(c);
    expect(s.placed).toBe(true);
    expect(s.over).toBe(false);
    const first = await hook<SweeperCell>(c, "cell", 4, 4);
    expect(first.mine).toBe(false);
    expect(first.adj).toBe(0);
    expect(s.revealed).toBeGreaterThan(8);

    // Flag / unflag a hidden cell with right-click
    let hidden: [number, number] | null = null;
    for (let r = 0; r < 9 && !hidden; r++) for (let col = 0; col < 9 && !hidden; col++) if (!(await hook<SweeperCell>(c, "cell", r, col)).open) hidden = [r, col];
    expect(hidden).not.toBeNull();
    await click(c, await hook<Pt>(c, "cellCenter", ...hidden!), { button: "right" });
    expect((await state<SSweeper>(c)).flags).toBe(1);
    await click(c, await hook<Pt>(c, "cellCenter", ...hidden!), { button: "right" });
    expect((await state<SSweeper>(c)).flags).toBe(0);

    // Keyboard: arrows move the cursor, F toggles a flag at the cursor
    const before = (await state<SSweeper>(c)).cursor;
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowUp");
    const after = (await state<SSweeper>(c)).cursor;
    expect(after.r + after.c).toBe(Math.max(0, before.r - 1) + Math.max(0, before.c - 1));

    // Chording on a deterministic board
    await page.keyboard.press("n");
    await hook(c, "setMines", [[0, 1], [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 6], [8, 7], [8, 8]]);
    await click(c, await hook<Pt>(c, "cellCenter", 0, 0));
    expect((await state<SSweeper>(c)).revealed).toBe(1);
    await click(c, await hook<Pt>(c, "cellCenter", 0, 1), { button: "right" });
    await click(c, await hook<Pt>(c, "cellCenter", 0, 0)); // chord: flags == number
    s = await state<SSweeper>(c);
    expect(s.revealed).toBe(3);
    expect((await hook<SweeperCell>(c, "cell", 1, 0)).open).toBe(true);
    expect((await hook<SweeperCell>(c, "cell", 1, 1)).open).toBe(true);

    // Keyboard reveal: move cursor to a safe zero cell and press Space -> floods to a win
    for (let i = 0; i < 9; i++) await page.keyboard.press("ArrowDown");
    for (let i = 0; i < 9; i++) await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowUp"); // (7,8) -> numbered cell next to bottom mines
    await page.keyboard.press("ArrowUp"); // (6,8) zero cell
    await page.keyboard.press("Space");
    s = await state<SSweeper>(c);
    expect(s.won).toBe(true);
    const go = await expectGameOver(c);
    expect(go.payload.score).toBeGreaterThanOrEqual(100);
    expect(go.payload.score).toBeLessThanOrEqual(1000);
    expect(go.payload.stats.won).toBe(true);
    expect((await messages(page)).some((m) => m.type === "achievement" && m.payload?.id === "first-thaw")).toBe(true);
    expect((await messages(page)).some((m) => m.type === "save")).toBe(true);

    // Restart button on the game-over screen
    await expect(c.frame.locator("#bv-restart")).toBeVisible();
    await c.frame.locator("#bv-restart").click();
    s = await state<SSweeper>(c);
    expect(s.mode).toBe("playing");
    expect(s.revealed).toBe(0);
    expect(s.over).toBe(false);
    noErrors(c);
  });

  test.describe("touch", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    test("tap reveal, long-press flag, flag mode, lose, host restart", async ({ page }) => {
      const c = await openGame(page, "frostbite-sweeper");
      await hook(c, "seed", 7);
      await c.frame.locator("#sw-expert").tap();
      let s = await state<SSweeper>(c);
      expect(s.rotated).toBe(true); // 30x16 board turns to fit the portrait screen

      const tapAt = async (r: number, col: number) => {
        const p = P(c, await hook<Pt>(c, "cellCenter", r, col));
        await page.touchscreen.tap(p.x, p.y);
      };
      await tapAt(8, 15);
      s = await state<SSweeper>(c);
      expect(s.revealed).toBeGreaterThan(8);
      expect((await hook<SweeperCell>(c, "cell", 8, 15)).adj).toBe(0);

      // long-press flags a hidden cell
      const cdp = await cdpTouch(c);
      let hidden: [number, number] | null = null;
      for (let r = 0; r < 16 && !hidden; r++) if (!(await hook<SweeperCell>(c, "cell", r, 0)).open) hidden = [r, 0];
      const hp = P(c, await hook<Pt>(c, "cellCenter", ...hidden!));
      await touch(cdp, "touchStart", [hp]);
      await page.waitForTimeout(650);
      await touch(cdp, "touchEnd", []);
      expect((await state<SSweeper>(c)).flags).toBe(1);
      expect((await hook<SweeperCell>(c, "cell", ...hidden!)).flag).toBe(true);

      // flag mode toggle: taps place flags
      await c.frame.locator("#sw-flag").tap();
      expect((await state<SSweeper>(c)).flagMode).toBe(true);
      let hidden2: [number, number] | null = null;
      for (let r = 0; r < 16 && !hidden2; r++) if (!(await hook<SweeperCell>(c, "cell", r, 29)).open) hidden2 = [r, 29];
      await tapAt(...hidden2!);
      expect((await state<SSweeper>(c)).flags).toBe(2);
      await c.frame.locator("#sw-flag").tap();

      // Lose: deterministic mine under the finger
      await hook(c, "start", "beginner");
      await hook(c, "setMines", [[4, 4], [0, 0], [0, 8], [8, 0], [8, 8], [2, 2], [2, 6], [6, 2], [6, 6], [4, 0]]);
      await tapAt(4, 4);
      s = await state<SSweeper>(c);
      expect(s.over).toBe(true);
      expect(s.won).toBe(false);
      const go = await expectGameOver(c);
      expect(go.payload.stats.won).toBe(false);

      await hostRestart(c);
      await expect.poll(async () => (await state<SSweeper>(c)).over).toBe(false);
      s = await state<SSweeper>(c);
      expect(s.mode).toBe("playing");
      expect(s.revealed).toBe(0);
      noErrors(c);
    });
  });
});

// ---------------------------------------------------------------- tower defense
test.describe("frostline-defense", () => {
  test("build, upgrade, keyboard build, waves, defeat, restart, victory", async ({ page }) => {
    const c = await openGame(page, "frostline-defense");
    await hook(c, "seed", 99);
    await c.frame.locator("#td-play").click();
    let s = await state<SDefense>(c);
    expect(s.mode).toBe("playing");
    expect(s.gold).toBe(160);
    expect(await hook<boolean>(c, "isPath", 5, 3)).toBe(false);

    // mouse: choose Bolt, click a tile
    await c.frame.locator('[data-type="bolt"]').click();
    expect((await state<SDefense>(c)).placing).toBe("bolt");
    await click(c, await hook<Pt>(c, "tileCenter", 5, 3));
    s = await state<SDefense>(c);
    expect(s.towers).toEqual([{ type: "bolt", x: 5, y: 3, level: 1 }]);
    expect(s.gold).toBe(110);

    // clicking the path does nothing
    await click(c, await hook<Pt>(c, "tileCenter", 3, 3));
    expect((await state<SDefense>(c)).towers.length).toBe(1);

    // keyboard: 3 = mortar, arrow the cursor and Enter to build
    const hov = P(c, await hook<Pt>(c, "tileCenter", 5, 3));
    await page.mouse.move(hov.x, hov.y); // the keyboard cursor starts at the hovered tile
    await page.keyboard.press("3");
    expect((await state<SDefense>(c)).placing).toBe("mortar");
    await page.keyboard.press("ArrowDown"); // (5,4)
    await page.keyboard.press("Enter");
    s = await state<SDefense>(c);
    expect(s.towers.length).toBe(2);
    expect(s.towers[1]).toEqual({ type: "mortar", x: 5, y: 4, level: 1 });
    expect(s.gold).toBe(20);
    await page.keyboard.press("Escape"); // cancel placement, not pause
    expect((await state<SDefense>(c)).placing).toBe(null);
    expect((await state<SDefense>(c)).mode).toBe("playing");

    // select tower + upgrade via panel button
    await hook(c, "giveGold", 200);
    await click(c, await hook<Pt>(c, "tileCenter", 5, 3));
    expect((await state<SDefense>(c)).selected).toEqual({ x: 5, y: 3, level: 1 });
    await c.frame.locator("#td-upgrade").click();
    s = await state<SDefense>(c);
    expect(s.towers[0]?.level).toBe(2);
    expect(s.gold).toBe(220 - 45);

    // sell with keyboard
    await page.keyboard.press("s");
    s = await state<SDefense>(c);
    expect(s.towers.length).toBe(1);
    expect(s.gold).toBe(175 + Math.floor((50 + 45) * 0.7));

    // speed toggle + start wave
    await page.keyboard.press("f");
    expect((await state<SDefense>(c)).speed).toBe(2);
    await c.frame.locator("#td-speed").click();
    expect((await state<SDefense>(c)).speed).toBe(3);
    await c.frame.locator("#td-wave").click();
    s = await state<SDefense>(c);
    expect(s.wave).toBe(1);
    expect(s.waveActive).toBe(true);
    await expect.poll(async () => (await state<SDefense>(c)).enemies).toBeGreaterThan(0);

    // let the real simulation run (calling waves with Space) until the line breaks
    await hook(c, "setLives", 1);
    for (let i = 0; i < 25 && !(await state<SDefense>(c)).over; i++) {
      if (!(await state<SDefense>(c)).waveActive) await page.keyboard.press("Space");
      await hook(c, "fastForward", 60);
    }
    s = await state<SDefense>(c);
    expect(s.over).toBe(true);
    expect(s.victory).toBe(false);
    const go = await expectGameOver(c, 1);
    expect(go.payload.score).toBe(s.score);
    expect(go.payload.stats.victory).toBe(false);
    expect((await messages(page)).some((m) => m.type === "score")).toBe(true);

    // host restart
    await hostRestart(c);
    await expect.poll(async () => (await state<SDefense>(c)).over).toBe(false);
    s = await state<SDefense>(c);
    expect(s.wave).toBe(0);
    expect(s.towers).toEqual([]);
    expect(s.lives).toBe(20);

    // victory at wave 20 still ends the run with gameOver
    await hook(c, "forceVictory");
    const win = await expectGameOver(c, 2);
    expect(win.payload.stats.victory).toBe(true);
    expect((await messages(page)).some((m) => m.type === "achievement" && m.payload?.id === "victory")).toBe(true);
    await expect(c.frame.locator("#bv-restart")).toBeVisible();
    await c.frame.locator("#bv-restart").click();
    expect((await state<SDefense>(c)).over).toBe(false);
    noErrors(c);
  });
});

// ---------------------------------------------------------------- orchard slash
test.describe("orchard-slash", () => {
  test("mouse swipe slices with combo, misses cost lives, restart, bomb ends run", async ({ page }) => {
    const c = await openGame(page, "orchard-slash");
    await hook(c, "seed", 3);
    await c.frame.locator("#os-play").click();
    await hook(c, "setAutoSpawn", false);
    await hook(c, "clear");
    for (const x of [300, 450, 600]) await hook(c, "spawnFruitAt", x, 250, { kind: "orange" });
    expect((await state<SOrchard>(c)).items.length).toBe(3);

    const a = P(c, { x: 180, y: 255 });
    const b = P(c, { x: 760, y: 245 });
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 12 });
    await page.mouse.up();
    let s = await state<SOrchard>(c);
    expect(s.sliced).toBe(3);
    expect(s.items.length).toBe(0);
    expect(s.bestCombo).toBe(3);
    expect(s.score).toBe(30 + 30); // 3 fruit + 3-fruit combo bonus

    // a click without dragging does not slice
    await hook(c, "spawnFruitAt", 500, 300, { kind: "apple" });
    await click(c, { x: 500, y: 300 });
    expect((await state<SOrchard>(c)).sliced).toBe(3);
    await hook(c, "clear");

    // misses: three dropped fruit end the run
    for (let i = 0; i < 3; i++) {
      await hook(c, "dropFruit");
      await expect.poll(async () => (await state<SOrchard>(c)).lives).toBe(2 - i);
    }
    s = await state<SOrchard>(c);
    expect(s.over).toBe(true);
    let go = await expectGameOver(c, 1);
    expect(go.payload.score).toBe(60);
    expect(go.payload.stats.reason).toBe("lives");

    await expect(c.frame.locator("#bv-restart")).toBeVisible();
    await c.frame.locator("#bv-restart").click();
    s = await state<SOrchard>(c);
    expect(s.over).toBe(false);
    expect(s.score).toBe(0);
    expect(s.lives).toBe(3);

    await hook(c, "setAutoSpawn", false);
    await hook(c, "clear");
    await hook(c, "spawnBombAt", 640, 280);
    const p1 = P(c, { x: 560, y: 280 }), p2 = P(c, { x: 720, y: 280 });
    await page.mouse.move(p1.x, p1.y);
    await page.mouse.down();
    await page.mouse.move(p2.x, p2.y, { steps: 6 });
    await page.mouse.up();
    go = await expectGameOver(c, 2);
    expect(go.payload.stats.reason).toBe("bomb");
    noErrors(c);
  });

  test.describe("touch", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    test("finger swipe slices fruit", async ({ page }) => {
      const c = await openGame(page, "orchard-slash");
      await c.frame.locator("#os-play").tap();
      await hook(c, "setAutoSpawn", false);
      await hook(c, "clear");
      await hook(c, "spawnFruitAt", 195, 300, { kind: "melon" });
      await hook(c, "spawnFruitAt", 195, 420, { kind: "plum" });
      const cdp = await cdpTouch(c);
      // diagonal-ish vertical swipe through both
      const pts = Array.from({ length: 12 }, (_, i) => P(c, { x: 190 + i, y: 220 + i * 25 }));
      await touch(cdp, "touchStart", [pts[0]!]);
      for (const p of pts.slice(1)) await touch(cdp, "touchMove", [p]);
      await touch(cdp, "touchEnd", []);
      const s = await state<SOrchard>(c);
      expect(s.sliced).toBe(2);
      expect(s.score).toBe(20);
      noErrors(c);
    });
  });
});

// ---------------------------------------------------------------- crystal cascade
test.describe("crystal-cascade", () => {
  // (r + 2c) % 6 has no matches; tweak row 0 so swapping (0,2)<->(1,2) makes 5-5-5
  const board = () => {
    const b = Array.from({ length: 8 }, (_, r) => Array.from({ length: 8 }, (_, c) => (r + 2 * c) % 6));
    b[0]![0] = 5;
    b[0]![1] = 5;
    return b;
  };
  const idle = async (c: Ctx) => expect.poll(async () => (await state<SCascade>(c)).phase, { timeout: 15_000 }).toBe("idle");

  test("invalid swap reverts, click / drag / keyboard swaps, game over, restart", async ({ page }) => {
    const c = await openGame(page, "crystal-cascade");
    await hook(c, "seed", 21);
    await c.frame.locator("#cc-play").click();
    await idle(c);
    await hook(c, "setBoard", board());
    const center = (r: number, col: number) => hook<Pt>(c, "cellCenter", r, col);

    // invalid swap: (0,3) <-> (0,4) makes nothing and reverts without costing a move
    const before = (await state<SCascade>(c)).board;
    await click(c, await center(0, 3));
    expect((await state<SCascade>(c)).selected).toEqual({ r: 0, c: 3 });
    await click(c, await center(0, 4));
    await idle(c);
    let s = await state<SCascade>(c);
    expect(s.moves).toBe(30);
    expect(s.board).toEqual(before);

    // click swap that matches
    await click(c, await center(0, 2));
    await click(c, await center(1, 2));
    await idle(c);
    s = await state<SCascade>(c);
    expect(s.moves).toBe(29);
    expect(s.score).toBeGreaterThanOrEqual(30);

    // drag swap: drag (1,2) upward onto (0,2)
    await hook(c, "setBoard", board());
    const from = P(c, await center(1, 2));
    const cs = await hook<number>(c, "cellSize");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y - cs * 0.8, { steps: 5 });
    await page.mouse.up();
    await idle(c);
    const scoreAfterDrag = (await state<SCascade>(c)).score;
    expect((await state<SCascade>(c)).moves).toBe(28);

    // keyboard swap: cursor to (0,2), Enter, Down, Enter
    await hook(c, "setBoard", board());
    for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowUp");
    for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    expect((await state<SCascade>(c)).cursor).toEqual({ r: 0, c: 2 });
    await page.keyboard.press("Enter");
    expect((await state<SCascade>(c)).selected).toEqual({ r: 0, c: 2 });
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await idle(c);
    s = await state<SCascade>(c);
    expect(s.moves).toBe(27);
    expect(s.score).toBeGreaterThan(scoreAfterDrag);

    // a 4-in-a-row forges a Striker special
    const b4 = board();
    b4[0]![3] = 5; // row 0: 5 5 4 5 ... -> swapping (0,2)<->(1,2) gives 5 5 5 5
    await hook(c, "setBoard", b4);
    await click(c, await center(0, 2));
    await click(c, await center(1, 2));
    await idle(c);
    expect((await messages(page)).some((m) => m.type === "achievement" && m.payload?.id === "gem-smith")).toBe(true);

    // last move ends the game
    await hook(c, "setMoves", 1);
    await hook(c, "setBoard", board());
    await click(c, await center(0, 2));
    await click(c, await center(1, 2));
    const go = await expectGameOver(c);
    s = await state<SCascade>(c);
    expect(s.over).toBe(true);
    expect(s.moves).toBe(0);
    expect(go.payload.score).toBe(s.score);

    await expect(c.frame.locator("#bv-restart")).toBeVisible();
    await c.frame.locator("#bv-restart").click();
    s = await state<SCascade>(c);
    expect(s.over).toBe(false);
    expect(s.moves).toBe(30);
    expect(s.score).toBe(0);
    noErrors(c);
  });
});

// ---------------------------------------------------------------- last light
test.describe("last-light", () => {
  test("keyboard move, mouse aim + fire, reload, death, restart", async ({ page }) => {
    const c = await openGame(page, "last-light");
    await hook(c, "seed", 5);
    await c.frame.locator("#ll-play").click();
    await hook(c, "setAutoWaves", false);
    let s = await state<SLight>(c);
    const x0 = s.x;

    await page.keyboard.down("d");
    await page.waitForTimeout(400);
    await page.keyboard.up("d");
    s = await state<SLight>(c);
    expect(s.x).toBeGreaterThan(x0 + 40);
    const y0 = s.y;
    await page.keyboard.down("ArrowUp");
    await page.waitForTimeout(300);
    await page.keyboard.up("ArrowUp");
    expect((await state<SLight>(c)).y).toBeLessThan(y0 - 30);

    // aim at a (frozen) zombie and hold fire
    await hook(c, "spawnZombie", "shambler", 0, 200, true);
    const target = P(c, await hook<Pt>(c, "playerScreen", 0, 200));
    await page.mouse.move(target.x, target.y);
    await page.mouse.down();
    await expect.poll(async () => (await state<SLight>(c)).kills, { timeout: 5000 }).toBe(1);
    await page.mouse.up();
    s = await state<SLight>(c);
    expect(s.score).toBe(10);
    expect(s.angle).toBeGreaterThan(1.3); // pointing down (+y)
    expect(s.mag).toBeLessThan(15);

    await page.keyboard.press("r");
    expect((await state<SLight>(c)).reloading).toBe(true);
    await expect.poll(async () => (await state<SLight>(c)).mag).toBe(15);

    // death
    await hook(c, "setHp", 5);
    await hook(c, "spawnZombie", "brute", 40, 0, false);
    await expect.poll(async () => (await state<SLight>(c)).over).toBe(true);
    const go = await expectGameOver(c);
    expect(go.payload.score).toBe((await state<SLight>(c)).score);
    expect(go.payload.stats.kills).toBe(1);
    expect((await messages(page)).some((m) => m.type === "achievement" && m.payload?.id === "first-blood")).toBe(true);

    await hostRestart(c);
    await expect.poll(async () => (await state<SLight>(c)).over).toBe(false);
    s = await state<SLight>(c);
    expect(s.hp).toBe(100);
    expect(s.score).toBe(0);
    noErrors(c);
  });

  test("pause / resume from the host freezes the game", async ({ page }) => {
    const c = await openGame(page, "last-light");
    await c.frame.locator("#ll-play").click();
    await hook(c, "setAutoWaves", false);
    await page.click("#pause");
    await expect.poll(async () => (await state<SLight>(c)).mode).toBe("paused");
    const s0 = await state<SLight>(c);
    await page.keyboard.down("d");
    await page.waitForTimeout(250);
    await page.keyboard.up("d");
    expect((await state<SLight>(c)).x).toBe(s0.x);
    await page.click("#resume");
    await expect.poll(async () => (await state<SLight>(c)).mode).toBe("playing");
    await page.click("#mute");
    noErrors(c);
  });

  test.describe("touch", () => {
    test.use({ viewport: { width: 844, height: 560 }, hasTouch: true, isMobile: true });
    test("twin virtual sticks move and fire", async ({ page }) => {
      const c = await openGame(page, "last-light");
      await hook(c, "seed", 8);
      await c.frame.locator("#ll-play").tap();
      await hook(c, "setAutoWaves", false);
      const s0 = await state<SLight>(c);
      await hook(c, "spawnZombie", "runner", 260, 0, true);

      const cdp = await cdpTouch(c);
      const L0 = P(c, { x: 150, y: 260 }), R0 = P(c, { x: 640, y: 260 });
      await touch(cdp, "touchStart", [{ ...L0, id: 1 }, { ...R0, id: 2 }]);
      // left stick pushes right, right stick pulls right (aim +x, far enough to fire)
      for (let i = 1; i <= 6; i++) {
        await touch(cdp, "touchMove", [{ x: L0.x + i * 10, y: L0.y, id: 1 }, { x: R0.x + i * 10, y: R0.y, id: 2 }]);
        await page.waitForTimeout(30);
      }
      await expect.poll(async () => (await state<SLight>(c)).kills, { timeout: 5000 }).toBe(1);
      await page.waitForTimeout(200);
      await touch(cdp, "touchEnd", []);
      const s = await state<SLight>(c);
      expect(s.x).toBeGreaterThan(s0.x + 20);
      expect(Math.abs(s.angle)).toBeLessThan(0.3);
      expect(s.shots).toBeGreaterThan(0);
      noErrors(c);
    });
  });
});
