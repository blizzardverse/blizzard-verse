/** A game made for a wide picture, on a phone that is held upright: it lies on its side, takes taps in the right place, and leads back to where it was opened. */
import { test, expect } from "../support/fixtures";
import { gameFrame, gameState, playerFrame } from "../support/games";

for (const slug of ["nova-strike", "last-light"]) {
  test(`${slug} plays sideways on an upright phone @mobile`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto(`/games/${slug}`);
    const player = page.locator(".player"), play = player.getByRole("button", { name: /^Play / });
    await play.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => Math.round(window.scrollY));
    await play.tap();
    await expect(player).toHaveAttribute("data-turn", "true");
    await expect(player).toHaveAttribute("data-phase", "playing", { timeout: 60_000 });
    const frame = await gameFrame(page), phase = async () => (await gameState<{ phase: string }>(frame)).phase;
    await expect.poll(phase, { timeout: 40_000 }).toBe("play");
    const [w, h] = await frame.evaluate(() => [window.innerWidth, window.innerHeight]);
    expect(w, "the game gets a wide picture").toBeGreaterThan(h ?? 0);

    // The pause button is at the top right of the game: at the bottom right of a phone held upright.
    const box = (await frame.locator('[data-a="pause"]').boundingBox())!, screen = page.viewportSize()!;
    expect(box.x).toBeGreaterThan(screen.width / 2);
    expect(box.y).toBeGreaterThan(screen.height / 2);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(phase).toBe("pause");

    const leave = (await frame.getByRole("button", { name: "Leave game" }).boundingBox())!;
    expect(leave.x, "nothing has to be scrolled to reach it").toBeGreaterThanOrEqual(0);
    await page.touchscreen.tap(leave.x + leave.width / 2, leave.y + leave.height / 2);
    await expect(playerFrame(page)).toHaveCount(0);
    await expect(player).toHaveAttribute("data-turn", "false");
    expect(new URL(page.url()).hash).toBe("");
    await page.waitForTimeout(700); // the page finds its height again
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(4);
  });
}
