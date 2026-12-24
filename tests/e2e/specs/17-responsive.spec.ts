/** Responsive: no horizontal overflow at 390 px on key pages (desktop project, narrow viewport). */
import { test, expect } from "../support/fixtures";
import { storageStatePath } from "../support/creds";
import { horizontalOverflow } from "../support/a11y";
import { startGame } from "../support/games";

test.use({ viewport: { width: 390, height: 844 } });

async function expectNoOverflow(page: import("@playwright/test").Page, label: string): Promise<void> {
  const o = await horizontalOverflow(page);
  expect(o.scrollWidth, `${label}: page wider than viewport; offenders: ${o.offenders.join(", ")}`).toBeLessThanOrEqual(o.clientWidth);
}

test.describe("responsive at 390px", () => {
  for (const path of ["/", "/games", "/games/frost-2048", "/categories", "/categories/arcade", "/collections/only-here", "/my", "/account", "/about", "/contact"]) {
    test(`${path} has no horizontal overflow`, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expectNoOverflow(page, path);
    });
  }

  test("game page with the player running has no horizontal overflow", async ({ page }) => {
    await page.goto("/games/frost-2048");
    await startGame(page, "frost-2048");
    await expectNoOverflow(page, "player");
    const box = await page.locator(".player iframe").boundingBox();
    expect(box?.width ?? 0).toBeLessThanOrEqual(390);
  });

  test.describe("admin", () => {
    test.use({ storageState: storageStatePath("owner") });
    for (const path of ["/admin/dashboard", "/admin/games", "/admin/banners"]) {
      test(`${path} has no horizontal overflow`, async ({ page }) => {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        await expectNoOverflow(page, path);
        await expect(page.getByRole("button", { name: "Open navigation" })).toBeVisible();
      });
    }
  });
});
