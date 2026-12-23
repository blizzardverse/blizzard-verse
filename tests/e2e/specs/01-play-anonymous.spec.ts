/** Journey 1: homepage → start a game without registration. */
import { test, expect, bvMessages } from "../support/fixtures";
import { SAMPLE, activeElementTag, openGame, playerFrame, readyCount, startGame } from "../support/games";

test.describe("journey 1: play without an account", () => {
  test("homepage → game page → Play starts the game in the page, with the keyboard in it", async ({ page, context }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);

    // Any globe on the shelf leads to a game page.
    const globe = page.locator('main a[href^="/games/"]:not([href*="#"])').filter({ visible: true }).first();
    await globe.click();
    await expect(page).toHaveURL(/\/games\/[a-z0-9-]+$/);

    // Nothing of the game is loaded before pressing Play.
    await expect(playerFrame(page)).toHaveCount(0);
    const frame = await startGame(page);
    const src = await frame.getAttribute("src");
    expect(src).toMatch(/^\/play\/[a-z0-9-]+\/index\.html/);
    expect(await readyCount(page)).toBeGreaterThan(0);
    await expect.poll(() => activeElementTag(page)).toBe("IFRAME");

    // No sign-in was required at any point.
    await expect(page).not.toHaveURL(/\/admin/);
    expect((await context.cookies()).some((c) => c.name.includes("bv_admin"))).toBe(false);
  });

  test("an uploaded game runs on its own origin in the strict sandbox", async ({ page }) => {
    const frame = await openGame(page, SAMPLE.slug);
    // Scripts and pointer lock only: no same-origin, forms, popups or top navigation.
    await expect(frame).toHaveAttribute("sandbox", "allow-scripts allow-pointer-lock");
    await expect(frame).toHaveAttribute("referrerpolicy", "no-referrer");
    const src = await frame.getAttribute("src");
    expect(new URL(src ?? "", page.url()).origin).not.toBe(new URL(page.url()).origin);
    expect((await bvMessages(page, "ready")).every((m) => m.fromPlayer)).toBe(true);
  });
});
