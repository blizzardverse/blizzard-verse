/** Journey 5: mobile touch play (runs in the "mobile" project: Pixel 7, hasTouch). */
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { gameFrame, gameState, openGame, playerFrame } from "../support/games";

/** Real touch drag through CDP (Playwright's touchscreen API only taps). */
async function touchDrag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const pt = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt(from[0], from[1]) });
  for (let i = 1; i <= 6; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(from[0] + ((to[0] - from[0]) * i) / 6, from[1] + ((to[1] - from[1]) * i) / 6) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

test.describe("journey 5: touch play", { tag: "@mobile" }, () => {
  test("the game fills the phone and swipes move the blocks", async ({ page }) => {
    await openGame(page, "frost-2048");
    const box = await playerFrame(page).boundingBox(), view = page.viewportSize();
    if (!box || !view) throw new Error("player not visible");
    expect(box.width).toBeGreaterThanOrEqual(view.width - 2);
    const frame = await gameFrame(page), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await expect.poll(async () => (await gameState<{ phase: string }>(frame)).phase, { timeout: 30_000 }).toBe("play");
    let moves = 0;
    for (const [dx, dy] of [[-0.3, 0], [0, 0.2], [0.3, 0], [0, -0.2]] as const) {
      await touchDrag(page, [cx - dx * box.width, cy - dy * box.height], [cx + dx * box.width, cy + dy * box.height]);
      await page.waitForTimeout(450);
      moves = (await gameState<{ moves: number }>(frame)).moves;
    }
    expect(moves).toBeGreaterThanOrEqual(2); // a swipe that changes nothing does not count
  });

  test("the phone's back button leaves the game, not the site", async ({ page }) => {
    await openGame(page, "gale-climb");
    await expect(page.locator(".player")).toHaveAttribute("data-cover", "true");
    await page.goBack();
    await expect(page).toHaveURL(/\/games\/gale-climb$/);
    await expect(playerFrame(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Play Gale Climb" })).toBeVisible();
  });
});
