/** Journey 14: SEO metadata, JSON-LD, sitemap.xml and robots.txt. */
import type { Page } from "@playwright/test";
import { test, expect, uniqueSuffix } from "../support/fixtures";
import { appUrl } from "../support/env";
import { createDraftGame } from "../support/admin";

async function meta(page: Page, selector: string): Promise<string | null> {
  return page.locator(selector).first().getAttribute("content");
}

async function jsonLd(page: Page): Promise<Record<string, unknown>[]> {
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  const out: Record<string, unknown>[] = [];
  for (const b of blocks) {
    const data: unknown = JSON.parse(b); // must be valid JSON
    for (const item of Array.isArray(data) ? data : [data]) if (item && typeof item === "object") out.push(item as Record<string, unknown>);
  }
  return out;
}

test.describe("journey 14: SEO", () => {
  test("game page: unique title, description, canonical, Open Graph, JSON-LD VideoGame", async ({ page }) => {
    // frostline-defense is never reviewed by the suite: no rating may be invented.
    await page.goto("/games/frostline-defense");
    const title = await page.title();
    expect(title).toContain("Frostline Defense");
    const description = await meta(page, 'meta[name="description"]');
    expect(description?.length ?? 0).toBeGreaterThan(30);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${appUrl()}/games/frostline-defense`);
    expect(await meta(page, 'meta[property="og:title"]')).toContain("Frostline Defense");
    expect(await meta(page, 'meta[property="og:description"]')).toBeTruthy();
    expect(await meta(page, 'meta[property="og:url"]')).toBe(`${appUrl()}/games/frostline-defense`);
    expect(await meta(page, 'meta[property="og:image"]')).toMatch(/^https?:\/\//);
    expect(await meta(page, 'meta[name="twitter:card"]')).toBe("summary_large_image");
    expect(await page.locator('meta[name="robots"][content*="noindex"]').count()).toBe(0);

    const ld = await jsonLd(page);
    const game = ld.find((x) => x["@type"] === "VideoGame");
    expect(game, "VideoGame JSON-LD").toBeTruthy();
    expect(game?.["@context"]).toBe("https://schema.org");
    expect(game?.name).toBe("Frostline Defense");
    expect(game?.url).toBe(`${appUrl()}/games/frostline-defense`);
    expect(game?.isAccessibleForFree).toBe(true);
    expect(game, "no ratings exist, so none may be claimed").not.toHaveProperty("aggregateRating");
    expect(ld.some((x) => x["@type"] === "BreadcrumbList")).toBe(true);

    // Titles are unique per game.
    await page.goto("/games/frost-2048");
    expect(await page.title()).not.toBe(title);
    expect(await page.title()).toContain("Frost 2048");
  });

  test("aggregateRating appears only with real ratings, and the page shows the same numbers", async ({ page, api, adminApi }) => {
    const r = await api.post("/api/v1/games/last-light/reviews", { data: { rating: 4, website: "" } });
    expect(r.status()).toBe(200);
    // Public pages are rebuilt hourly, or right after any change in the admin.
    const owner = await adminApi("owner");
    await createDraftGame(owner, `E2E Refresh ${uniqueSuffix()}`, `e2e-refresh-${uniqueSuffix()}`);
    await page.goto("/games/last-light");
    const game = (await jsonLd(page)).find((x) => x["@type"] === "VideoGame");
    const rating = game?.aggregateRating as { ratingCount: number; ratingValue: number; bestRating: number; worstRating: number } | undefined;
    expect(rating).toBeTruthy();
    expect(rating?.ratingCount).toBeGreaterThanOrEqual(1);
    expect(rating?.ratingValue).toBeGreaterThanOrEqual(1);
    expect(rating?.ratingValue).toBeLessThanOrEqual(5);
    expect(rating).toMatchObject({ bestRating: 5, worstRating: 1 });
    await expect(page.getByText(new RegExp(`${rating?.ratingValue.toFixed(1)} from ${rating?.ratingCount} ratings?`))).toBeVisible();
  });

  test("sitemap.xml lists published games but not drafts; robots.txt disallows /admin and /api", async ({ api, adminApi }) => {
    const owner = await adminApi("owner");
    const id = uniqueSuffix();
    const draft = await createDraftGame(owner, `E2E Hidden ${id}`, `e2e-hidden-${id}`);

    const sitemap = await api.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);
    expect(sitemap.headers()["content-type"]).toContain("xml");
    const xml = await sitemap.text();
    expect(xml).toContain(`<loc>${appUrl()}/games/frost-2048</loc>`);
    expect(xml).toContain(`<loc>${appUrl()}/games/last-light</loc>`);
    expect(xml).not.toContain(draft.slug);
    expect(xml).not.toContain("/admin");

    const robots = await api.get("/robots.txt");
    expect(robots.status()).toBe(200);
    const txt = await robots.text();
    expect(txt).toMatch(/^Disallow: \/admin$/m);
    expect(txt).toMatch(/^Disallow: \/api$/m);
    expect(txt).toContain(`Sitemap: ${appUrl()}/sitemap.xml`);
  });

  test("missing and unpublished games are real 404s marked noindex", async ({ page }) => {
    const res = await page.goto(`/games/does-not-exist-${uniqueSuffix()}`);
    expect(res?.status()).toBe(404);
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
  });
});
