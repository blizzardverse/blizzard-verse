/**
 * All 10 seeded games load through the real platform player (not the
 * harness) and post `ready`; a real Frost 2048 game over is replay-verified.
 * Detailed gameplay is covered by tests/games/*.spec.ts.
 */
import { test, expect, bvMessages, jsonOf } from "../support/fixtures";
import { GAME_SLUGS, activeElementTag, gameFrame, gameState, openGame, playerFrame } from "../support/games";

test.describe("games through the platform player", () => {
  for (const slug of GAME_SLUGS) {
    test(`${slug} loads in the sandboxed player and posts ready`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const frame = await openGame(page, slug);
      await expect(frame).toHaveAttribute("sandbox", "allow-scripts allow-pointer-lock");
      const ready = await bvMessages(page, "ready");
      expect(ready.filter((m) => m.fromPlayer).length).toBeGreaterThanOrEqual(1);
      await expect.poll(() => activeElementTag(page)).toBe("IFRAME");
      expect(errors, errors.join("\n")).toEqual([]);
    });
  }

  test("Frost 2048: a real game over submits a score that comes back verified", async ({ page }) => {
    test.setTimeout(300_000);
    const session = page.waitForResponse((r) => r.url().includes("/api/v1/games/frost-2048/score-session") && r.request().method() === "POST");
    await openGame(page, "frost-2048");
    expect((await session).status()).toBe(200);

    const frame = await gameFrame(page);
    await page.frameLocator("#play iframe").locator("#game").click({ position: { x: 100, y: 300 } });

    const submitted = page.waitForResponse((r) => r.url().includes("/api/v1/games/frost-2048/scores") && r.request().method() === "POST", { timeout: 280_000 });
    const keys = ["ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight"];
    for (let i = 0; i < 8000; i++) {
      await page.keyboard.press(keys[Math.floor(Math.random() * keys.length)] ?? "ArrowLeft");
      if (i % 30 === 0 && (await gameState<{ over: boolean }>(frame)).over) break;
    }
    expect((await gameState<{ over: boolean }>(frame)).over).toBe(true);

    const gameover = await bvMessages(page, "gameover");
    expect(gameover).toHaveLength(1);
    expect(gameover[0]?.payload?.replay, "Frost 2048 sends its replay").toBeTruthy();

    const res = await submitted;
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { accepted: boolean; verified: boolean; status: string };
    expect(body).toMatchObject({ accepted: true, verified: true, status: "accepted" });

    const result = page.locator("#play").getByRole("dialog");
    await expect(result.getByText("Verified score")).toBeVisible();
    await expect(playerFrame(page)).toBeVisible();

    // It shows up on the verified leaderboard.
    const board = await page.request.get("/api/v1/games/frost-2048/leaderboard?verified=1");
    const rows = await jsonOf<{ items: { score: number; verified?: boolean }[] }>(board);
    expect(rows.items.length).toBeGreaterThan(0);
  });
});
