import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The real public components with motion integrated (Hero, GameGrid/GameCard,
 * CategoryTiles, PlayerLauncher, FavoriteButton) on mock DTOs at
 * /motion-lab/public. Public routes need MongoDB, so this is where Phase 2 is verified.
 */
const shots = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../test-results/ui-motion/screens");

async function open(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    const w = window as Window & { __shifts?: { t: number; v: number }[]; __fontsAt?: number };
    w.__shifts = [];
    window.addEventListener("load", () => void document.fonts.ready.then(() => (w.__fontsAt = performance.now())));
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) w.__shifts?.push({ t: e.startTime, v: e.value });
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto("/motion-lab/public", { waitUntil: "load" });
  await expect(page.getByTestId("motion-state")).toHaveAttribute("data-hydrated", "true", { timeout: 20_000 });
  return errors;
}
const cls = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    const w = window as Window & { __shifts?: { t: number; v: number }[]; __fontsAt?: number };
    return (w.__shifts ?? []).filter((s) => s.t > (w.__fontsAt ?? 0)).reduce((a, s) => a + s.v, 0);
  });

test("hero, cards, tiles, launcher, favorite: motion integrated, a11y intact, CLS 0", async ({ page }, info) => {
  const errors = await open(page);
  const h1 = page.getByRole("heading", { level: 1, name: "Frost 2048" });
  await expect(h1).toBeVisible();
  await expect(page.locator("section[aria-labelledby=hero-title]")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Play now" })).toHaveAttribute("href", "/games/frost-2048#play");
  // Card links keep their accessible names and stretched-link behaviour.
  await expect(page.getByRole("link", { name: "Glacier Dash" }).first()).toBeVisible();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(shots, `public-${info.project.name}.png`) });
  if (info.project.name === "desktop") {
    await expect(page.locator("[data-pixel-snow]")).toHaveAttribute("data-running", "true", { timeout: 5000 });
    const tile = page.locator("#categories [data-spotlight]").first();
    await tile.scrollIntoViewIfNeeded();
    const tb = await tile.boundingBox();
    if (!tb) throw new Error("no tile");
    await page.mouse.move(tb.x + 30, tb.y + 30);
    await expect(tile).toHaveAttribute("data-spot-on");
    // Hovering the stretched title link still lights the card art.
    const title = page.locator("#grid-section h3 a").first();
    await title.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1000); // let the row settle in first
    await title.hover();
    await page.waitForTimeout(300);
    await expect(page.locator("#grid-section [data-spotlight]").first()).toHaveAttribute("data-spot-on");
    await page.screenshot({ path: path.join(shots, `public-desktop-hover.png`) });
  } else {
    await expect(page.locator("[data-pixel-snow]")).toHaveCount(0);
  }
  // Grid items below the fold settle in, then are fully visible.
  await page.locator("#detail-section").scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  for (const li of await page.locator("#grid-section li").all()) {
    await li.scrollIntoViewIfNeeded();
  }
  await page.waitForTimeout(900);
  for (const li of await page.locator("#grid-section li").all()) expect(await li.evaluate((n) => getComputedStyle(n).opacity)).toBe("1");
  // Launcher Play button: magnet for a mouse only.
  const play = page.getByRole("button", { name: "Play Frost 2048" });
  await play.scrollIntoViewIfNeeded();
  if (info.project.name === "desktop") {
    const pb = await play.boundingBox();
    if (!pb) throw new Error("no play");
    await page.mouse.move(pb.x + pb.width + 10, pb.y + pb.height / 2);
    await expect.poll(() => page.locator("[data-magnetic]").last().evaluate((el) => el.style.transform)).toMatch(/translate3d/);
  }
  // Favorite: spark on add, toast still fires, aria-pressed toggles.
  const fav = page.getByRole("button", { name: "Favorite" });
  await fav.click();
  await expect(page.getByRole("button", { name: "Favorited" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-spark-burst]")).toHaveCount(1);
  await expect(page.locator("[data-spark-burst]")).toHaveCount(0, { timeout: 2000 });
  await page.screenshot({ path: path.join(shots, `public-${info.project.name}-full.png`), fullPage: true });
  expect(await cls(page)).toBe(0);
  expect(errors).toEqual([]);
});

test("reduced motion: public components are static and complete", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors = await open(page);
  const running = await page.evaluate(() => document.querySelector("[data-motion-reveal]")?.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length ?? -1);
  expect(running).toBe(0);
  for (const li of await page.locator("#grid-section li").all()) expect(await li.evaluate((n) => n.style.opacity)).toBe("");
  await page.getByRole("button", { name: "Favorite" }).click();
  await expect(page.locator("[data-spark-burst]")).toHaveCount(0);
  expect(await cls(page)).toBe(0);
  expect(errors).toEqual([]);
});
