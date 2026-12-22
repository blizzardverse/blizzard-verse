/** Keyboard navigation basics and an accessibility smoke test (landmarks, single h1, labelled controls). */
import { test, expect } from "../support/fixtures";
import { storageStatePath } from "../support/creds";
import { a11yReport, focusInfo } from "../support/a11y";

const PUBLIC_PAGES = ["/", "/games", "/games/frost-2048", "/categories", "/categories/puzzle", "/search?q=frost", "/my", "/privacy-policy", "/admin/login"];

test.describe("keyboard", () => {
  test("skip link is the first stop, becomes visible and moves focus to main", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe("main");
  });

  test("tabbing through the header shows a visible focus indicator on every stop", async ({ page }) => {
    await page.goto("/");
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press("Tab");
      const f = await focusInfo(page);
      expect(f.tag, `stop ${i + 1}`).not.toBe("BODY");
      expect(f.focusVisible, `stop ${i + 1} (${f.tag} "${f.text}") matches :focus-visible`).toBe(true);
      expect(f.indicator, `stop ${i + 1} (${f.tag} "${f.text}") has an outline/ring`).toBe(true);
    }
  });

  test("dialog: focus moves in, Tab is trapped, Escape closes and focus returns", async ({ page }) => {
    await page.goto("/games/frost-2048");
    const opener = page.getByRole("button", { name: "Report a problem" });
    await opener.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Report a problem" });
    await expect(dialog).toBeVisible();
    expect((await focusInfo(page)).inDialog).toBe(true);
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press(i % 4 === 3 ? "Shift+Tab" : "Tab");
      expect((await focusInfo(page)).inDialog, `Tab ${i + 1} stays in the dialog`).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test("tabs are operable with arrow keys", async ({ page }) => {
    await page.goto("/games/frost-2048");
    const about = page.getByRole("tab", { name: "About" });
    await about.focus();
    await page.keyboard.press("ArrowRight");
    const reviews = page.getByRole("tab", { name: /^Reviews/ });
    await expect(reviews).toBeFocused();
    await expect(reviews).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel")).toContainText(/Rate this game/);
  });
});

test.describe("accessibility smoke", () => {
  for (const path of PUBLIC_PAGES) {
    test(`${path}: landmarks, one h1, labelled controls, named buttons/links`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("main")).toHaveCount(1);
      if (!path.startsWith("/admin")) {
        await expect(page.getByRole("banner")).toHaveCount(1);
        await expect(page.getByRole("contentinfo")).toHaveCount(1);
        await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(1);
      }
      const r = await a11yReport(page);
      expect(r.lang).toMatch(/^en/);
      expect(r.h1Count, "exactly one h1").toBe(1);
      expect(r.unlabelledControls, "unlabelled form controls").toEqual([]);
      expect(r.unnamedButtons, "buttons without an accessible name").toEqual([]);
      expect(r.unnamedLinks, "links without an accessible name").toEqual([]);
      expect(r.imagesWithoutAlt, "img without alt").toEqual([]);
    });
  }

  test.describe("admin", () => {
    test.use({ storageState: storageStatePath("owner") });
    for (const path of ["/admin/dashboard", "/admin/games", "/admin/games/new", "/admin/categories", "/admin/homepage"]) {
      test(`${path}: one h1, main landmark, labelled controls`, async ({ page }) => {
        await page.goto(path);
        await expect(page.getByRole("main")).toHaveCount(1);
        await expect(page.getByRole("navigation", { name: "Admin" })).toBeVisible();
        const r = await a11yReport(page);
        expect(r.h1Count).toBe(1);
        expect(r.unlabelledControls).toEqual([]);
        expect(r.unnamedButtons).toEqual([]);
        expect(r.unnamedLinks).toEqual([]);
      });
    }
  });
});
