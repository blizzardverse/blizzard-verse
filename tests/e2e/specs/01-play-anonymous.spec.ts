/** Journey 1: homepage → start a game without registration. */
import { test, expect, bvMessages } from "../support/fixtures";
import { activeElementTag, playerFrame, readyCount, startGame } from "../support/games";

test.describe("journey 1: play without an account", () => {
  test("homepage → game page → Play starts a sandboxed, focused game", async ({ page, context }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);

    // Any game card on the homepage leads to a game page.
    const card = page.locator('main a[href^="/games/"]:not([href*="?"])').first();
    await expect(card).toBeVisible();
    await card.click();
    await expect(page).toHaveURL(/\/games\/[a-z0-9-]+(#play)?$/);

    // Nothing from the game is loaded before pressing Play.
    await expect(playerFrame(page)).toHaveCount(0);
    const frame = await startGame(page);

    // No sign-in was required at any point.
    await expect(page).not.toHaveURL(/\/admin/);
    expect((await context.cookies()).some((c) => c.name.includes("bv_admin"))).toBe(false);

    // Exact sandbox: scripts + pointer lock only (no same-origin, forms, popups, top navigation).
    await expect(frame).toHaveAttribute("sandbox", "allow-scripts allow-pointer-lock");
    await expect(frame).toHaveAttribute("referrerpolicy", "no-referrer");
    const src = await frame.getAttribute("src");
    expect(src, "game is served from the separate game origin").toBeTruthy();
    expect(new URL(src ?? "", page.url()).origin).not.toBe(new URL(page.url()).origin);

    // The game spoke the SDK protocol from inside the player iframe.
    expect(await readyCount(page)).toBeGreaterThan(0);
    expect((await bvMessages(page, "ready")).every((m) => m.fromPlayer)).toBe(true);

    // Keyboard focus moved into the game.
    await expect.poll(() => activeElementTag(page)).toBe("IFRAME");

    // The loading overlay is gone.
    await expect(page.locator("#play").getByRole("status").filter({ hasText: /^Loading/ })).toHaveCount(0);
  });
});
