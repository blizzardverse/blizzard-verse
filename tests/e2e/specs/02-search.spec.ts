/** Journey 2: search with debounced suggestions → detail → play. */
import { test, expect } from "../support/fixtures";
import { startGame } from "../support/games";

test.describe("journey 2: search", () => {
  test("debounced suggestions lead to the game page and the game starts", async ({ page }) => {
    const suggestCalls: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/v1/search/suggest")) suggestCalls.push(r.url());
    });
    await page.goto("/");
    const box = page.getByRole("banner").getByRole("combobox", { name: "Search games" });
    await box.click();
    await box.pressSequentially("serpent", { delay: 25 });

    const option = page.getByRole("option", { name: /Ice Serpent/ });
    await expect(option).toBeVisible();
    await expect(box).toHaveAttribute("aria-expanded", "true");
    // 7 keystrokes inside the 180 ms debounce window → far fewer than 7 requests.
    expect(suggestCalls.length).toBeGreaterThanOrEqual(1);
    expect(suggestCalls.length).toBeLessThanOrEqual(3);
    expect(suggestCalls.at(-1)).toContain("q=serpent");

    // Keyboard selection (aria-activedescendant) works too; use the mouse here.
    await option.click();
    await expect(page).toHaveURL(/\/games\/ice-serpent$/);
    await expect(page.getByRole("heading", { level: 1, name: "Ice Serpent" })).toBeVisible();
    await startGame(page, "ice-serpent");
  });

  test("keyboard: arrow to a suggestion, Escape closes, Enter submits to the results page", async ({ page }) => {
    await page.goto("/");
    const box = page.getByRole("banner").getByRole("combobox", { name: "Search games" });
    await box.fill("frost");
    await expect(page.getByRole("option").first()).toBeVisible();
    await box.press("ArrowDown");
    await expect(box).toHaveAttribute("aria-activedescendant", /.+/);
    await box.press("Escape");
    await expect(box).toHaveAttribute("aria-expanded", "false");
    await box.press("Enter");
    await expect(page).toHaveURL(/\/search\?q=frost/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("frost");
    await expect(page.getByRole("main").getByRole("link", { name: "Frost 2048", exact: true })).toBeVisible();
  });
});
