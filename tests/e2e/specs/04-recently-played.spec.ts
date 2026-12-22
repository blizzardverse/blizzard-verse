/** Journey 4: recently played shows after playing. */
import { test, expect } from "../support/fixtures";
import { openGame } from "../support/games";

test.describe("journey 4: recently played", () => {
  test("a played game appears under Recently played and Continue playing", async ({ page }) => {
    await page.goto("/my");
    const recent = page.getByRole("region", { name: "Recently played" });
    await expect(recent.getByRole("link", { name: "Frost Blocks", exact: true })).toHaveCount(0);

    await openGame(page, "frost-blocks");

    await page.goto("/my");
    await expect(recent.getByRole("link", { name: "Frost Blocks", exact: true })).toBeVisible();
    await page.reload();
    await expect(recent.getByRole("link", { name: "Frost Blocks", exact: true })).toBeVisible();

    await page.goto("/");
    await expect(page.getByRole("region", { name: "Continue playing" }).getByRole("link", { name: "Frost Blocks", exact: true })).toBeVisible();
  });
});
