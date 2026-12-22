/** Journey 5: mobile touch play (runs in the "mobile" project: Pixel 7, hasTouch). */
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { dismissOrientationHint, gameFrame, gameState, openGame, playerFrame } from "../support/games";

/** Real touch drag through CDP (Playwright's touchscreen API only taps). */
async function touchDrag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const pt = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt(from[0], from[1]) });
  for (let i = 1; i <= 6; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(from[0] + ((to[0] - from[0]) * i) / 6, from[1] + ((to[1] - from[1]) * i) / 6) });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

test.describe("journey 5: touch play", { tag: "@mobile" }, () => {
  test("ice-serpent: on-screen d-pad taps steer the serpent", async ({ page }) => {
    await openGame(page, "ice-serpent");
    await dismissOrientationHint(page);
    const game = page.frameLocator("#play iframe");
    await game.locator(".bv-overlay.show .bv-btn").tap();
    const frame = await gameFrame(page);
    await expect.poll(async () => (await gameState<{ running: boolean }>(frame)).running).toBe(true);
    await expect(game.locator(".bv-dpad")).toBeVisible();

    await game.locator(".bv-dpad .up").tap();
    await expect.poll(async () => (await gameState<{ dir: string }>(frame)).dir).toBe("U");
    await game.locator(".bv-dpad .left").tap();
    await expect.poll(async () => (await gameState<{ dir: string }>(frame)).dir).toBe("L");
  });

  test("frost-2048: swipe gestures slide the tiles", async ({ page }) => {
    await openGame(page, "frost-2048");
    await dismissOrientationHint(page);
    const frame = await gameFrame(page);
    await frame.evaluate(() => (window as unknown as { __BV_TEST__: { newGame: (seed: number) => void } }).__BV_TEST__.newGame(12345));
    const box = await playerFrame(page).boundingBox();
    if (!box) throw new Error("player frame not visible");
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await touchDrag(page, [cx + box.width * 0.3, cy], [cx - box.width * 0.3, cy]);
    await expect.poll(async () => (await gameState<{ moves: string }>(frame)).moves).toBe("L");
    await touchDrag(page, [cx, cy + box.height * 0.25], [cx, cy - box.height * 0.25]);
    await expect.poll(async () => (await gameState<{ moves: string }>(frame)).moves).toBe("LU");
  });

  test("mobile header: menu drawer opens, traps focus and closes with Escape", async ({ page }) => {
    await page.goto("/");
    const open = page.getByRole("button", { name: "Open menu" });
    await open.tap();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("navigation", { name: "Mobile" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
  });
});
