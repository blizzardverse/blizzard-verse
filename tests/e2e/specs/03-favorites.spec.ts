/** Journey 3: a favorite persists after navigation and reload (stored in this browser, no account). */
import { test, expect } from "../support/fixtures";

test.describe("journey 3: favorites", () => {
  test("favorite survives navigation and reload and shows on /my and the homepage", async ({ page }) => {
    await page.goto("/games/glacier-dash");
    await page.getByRole("button", { name: "Favorite", exact: true }).click();
    const pressed = page.getByRole("button", { name: "Favorited" });
    await expect(pressed).toHaveAttribute("aria-pressed", "true");

    await page.goto("/games");
    await page.goto("/my");
    const favorites = page.getByRole("region", { name: "Favorites" });
    await expect(favorites.getByRole("link", { name: "Glacier Dash", exact: true })).toBeVisible();

    await page.reload();
    await expect(favorites.getByRole("link", { name: "Glacier Dash", exact: true })).toBeVisible();

    await page.goto("/");
    await expect(page.getByRole("region", { name: "Your favorites" }).getByRole("link", { name: "Glacier Dash", exact: true })).toBeVisible();

    await page.goto("/games/glacier-dash");
    await expect(pressed).toBeVisible();
    // Toggling again removes it.
    await pressed.click();
    await expect(page.getByRole("button", { name: "Favorite", exact: true })).toHaveAttribute("aria-pressed", "false");
    await page.goto("/my");
    await expect(page.getByRole("region", { name: "Favorites" }).getByRole("link", { name: "Glacier Dash", exact: true })).toHaveCount(0);
  });
});
