/** Journey 2: search → game page → play. The list is in the page, so there are no requests to wait for. */
import { test, expect } from "../support/fixtures";
import { startGame } from "../support/games";

test.describe("journey 2: search", () => {
  test("typing finds a game and a click opens it", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Search games" }).click();
    const box = page.getByRole("combobox", { name: "Search games" });
    await expect(box).toBeFocused();
    await box.pressSequentially("serpent", { delay: 20 });
    await page.getByRole("option", { name: /Ice Serpent/ }).click();
    await expect(page).toHaveURL(/\/games\/ice-serpent$/);
    await expect(page.getByRole("heading", { level: 1, name: "Ice Serpent" })).toBeVisible();
    await startGame(page, "ice-serpent");
  });

  test("keyboard: / opens it, arrows choose, Enter plays, Escape closes", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Search games" })).toBeVisible();
    await expect(async () => { await page.keyboard.press("/"); await expect(page.getByRole("dialog", { name: "Search games" })).toBeVisible({ timeout: 800 }); }).toPass();
    const box = page.getByRole("combobox", { name: "Search games" });
    await box.fill("frost");
    const first = await box.getAttribute("aria-activedescendant");
    await box.press("ArrowDown");
    await expect(box).not.toHaveAttribute("aria-activedescendant", first ?? "");
    const second = await box.getAttribute("aria-activedescendant");
    await box.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/games/${(second ?? "").replace("hit-", "")}$`));

    await expect(async () => { await page.keyboard.press("/"); await expect(page.getByRole("dialog", { name: "Search games" })).toBeVisible({ timeout: 800 }); }).toPass();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Search games" })).toHaveCount(0);
  });

  test("everyday words work, and nothing found offers a way on", async ({ page }) => {
    await page.goto("/games");
    await page.getByRole("button", { name: "Search games" }).click();
    const box = page.getByRole("combobox", { name: "Search games" });
    await box.fill("snake");
    await expect(page.getByRole("option", { name: /Ice Serpent/ })).toBeVisible();
    await box.fill("zzzzqq");
    await expect(page.getByText(/Nothing on the shelf matches/)).toBeVisible();
    await page.getByRole("button", { name: "puzzle", exact: true }).click();
    await expect(page.getByRole("option").first()).toBeVisible();
  });
});
