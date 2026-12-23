/** Journey 4: what you played shows up again. */
import { test, expect } from "../support/fixtures";
import { openGame } from "../support/games";

test("journey 4: a played game appears on the shelf and on the homepage", async ({ page }) => {
  await page.goto("/my");
  await expect(page.getByRole("region", { name: "Saved games" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Played lately" })).toHaveCount(0);

  await openGame(page, "frost-blocks");

  await page.goto("/my");
  const lately = page.getByRole("region", { name: "Played lately" });
  await expect(lately.getByRole("link", { name: /Frost Blocks/ })).toBeVisible();
  await page.reload();
  await expect(lately.getByRole("link", { name: /Frost Blocks/ })).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("region", { name: "Where you left off" }).getByRole("link", { name: /Frost Blocks/ })).toBeVisible();
});
