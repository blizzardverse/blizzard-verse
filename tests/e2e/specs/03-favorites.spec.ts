/** Journey 3: a saved game stays saved after navigation and reload (kept in this browser, no account). */
import { test, expect } from "../support/fixtures";

test.describe("journey 3: the shelf", () => {
  test("a saved game survives navigation and reload and can be taken off again", async ({ page }) => {
    await page.goto("/games/glacier-dash");
    await page.getByRole("button", { name: "Put Glacier Dash on your shelf" }).first().click();
    const off = page.getByRole("button", { name: "Take Glacier Dash off your shelf" }).first();
    await expect(off).toHaveAttribute("aria-pressed", "true");

    await page.goto("/my");
    const saved = page.getByRole("region", { name: "Saved games" });
    await expect(saved.getByRole("link", { name: /Glacier Dash/ })).toBeVisible();
    await page.reload();
    await expect(saved.getByRole("link", { name: /Glacier Dash/ })).toBeVisible();

    await page.goto("/games/glacier-dash");
    await off.click();
    await page.goto("/my");
    await expect(saved.getByText("Your shelf is empty.", { exact: false })).toBeVisible();
  });
});
