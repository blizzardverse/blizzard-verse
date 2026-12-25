/**
 * Games through the real player, with the database behind it: a score session is opened, a real
 * Frost 2048 game is replayed by the server, and the result reaches the leaderboard.
 * `pnpm test:games` plays all of the games; four of them load here.
 */
import { test, expect, bvMessages, jsonOf } from "../support/fixtures";
import { activeElementTag, gameFrame, gameState, openGame } from "../support/games";

test.describe("games through the player", () => {
  for (const slug of ["gale-climb", "last-light", "metro-dash", "carrom-king"]) {
    test(`${slug} loads, starts and takes the keyboard`, async ({ page }) => {
      test.setTimeout(180_000);
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await openGame(page, slug);
      const frame = await gameFrame(page);
      await expect.poll(async () => (await gameState<{ phase: string }>(frame)).phase, { timeout: 40_000 }).toBe("play");
      expect(await page.locator(".player iframe").getAttribute("src"), "started once, not again").not.toContain("a=");
      await expect.poll(() => activeElementTag(page)).toBe("IFRAME");
      expect(errors, errors.join("\n")).toEqual([]);
    });
  }

  test("a browser without 3D graphics is told so at once", async ({ page }) => {
    await page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
        return kind.startsWith("webgl") ? null : (real as (...a: unknown[]) => unknown).call(this, kind, ...rest);
      } as typeof real;
    });
    await page.goto("/games/metro-dash");
    await page.getByRole("button", { name: /^Play/ }).first().click();
    await expect(page.locator(".player").getByRole("alert")).toContainText("this browser has them switched off");
    await expect(page.locator(".player iframe")).toHaveCount(0);
  });

  test("Frost 2048: a finished game comes back verified and is on the board", async ({ page }) => {
    test.setTimeout(300_000);
    const session = page.waitForResponse((r) => r.url().includes("/api/v1/games/frost-2048/score-session") && r.request().method() === "POST", { timeout: 60_000 });
    await openGame(page, "frost-2048");
    expect((await session).status()).toBe(200);
    const frame = await gameFrame(page);
    await expect.poll(async () => (await gameState<{ phase: string }>(frame)).phase, { timeout: 40_000 }).toBe("play");

    const submitted = page.waitForResponse((r) => r.url().includes("/api/v1/games/frost-2048/scores") && r.request().method() === "POST", { timeout: 280_000 });
    // The game's own autopilot plays by the real rules. The server compares the length of a run with the
    // clock, so the game runs at its normal speed, without drawing the frames a slow machine has no time for.
    await frame.evaluate(async () => {
      const t = (window as unknown as { __BV_TEST__: { phase: string; state: { time: number }; auto(v: boolean): void; step(n: number, dt: number, draw: boolean): void } }).__BV_TEST__;
      const from = performance.now() - t.state.time * 1000;
      t.auto(true);
      while (t.phase === "play") {
        for (let i = 0; i < 60 && t.phase === "play" && t.state.time * 1000 < performance.now() - from; i++) t.step(1, 1 / 60, false);
        await new Promise((r) => setTimeout(r, 50));
      }
    });
    const res = await submitted;
    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({ accepted: true, verified: true, status: "accepted" });
    const over = await bvMessages(page, "gameover");
    expect(over).toHaveLength(1);
    expect(over[0]?.payload?.replay, "Frost 2048 sends its replay").toBeTruthy();

    const board = await jsonOf<{ items: { score: number; verified: boolean }[] }>(await page.request.get("/api/v1/games/frost-2048/leaderboard?verified=1"));
    expect(board.items.some((r) => r.verified && r.score === over[0]?.payload?.score)).toBe(true);
    await page.getByRole("heading", { name: "Top scores" }).scrollIntoViewIfNeeded(); // it loads when it comes into view
    await expect(page.getByRole("list", { name: "Top scores in Frost 2048" }).getByRole("listitem").first()).toBeVisible();
  });
});
