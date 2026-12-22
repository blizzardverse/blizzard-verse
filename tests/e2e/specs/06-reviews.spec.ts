/** Journey 6: review submission, honeypot rejection, rate-limit (429) message. */
import type { Page } from "@playwright/test";
import { test, expect, jsonOf, uniqueSuffix } from "../support/fixtures";
import { appOrigin } from "../support/env";

async function openReviews(page: Page, slug: string): Promise<void> {
  await page.goto(`/games/${slug}`);
  await page.getByRole("tab", { name: /^Reviews/ }).click();
}

async function chooseStars(page: Page, stars: number): Promise<void> {
  const radio = page.getByRole("radio", { name: new RegExp(`^${stars} stars?,`) });
  await page.locator("label").filter({ has: radio }).click();
  await expect(radio).toBeChecked();
}

test.describe("journey 6: reviews", () => {
  test("a visitor rates and reviews a game; the review is shown", async ({ page }) => {
    const marker = `Lovely icy fruit slicing ${uniqueSuffix()}`;
    await openReviews(page, "orchard-slash");
    await chooseStars(page, 4);
    await page.getByRole("textbox", { name: /^Review/ }).fill(marker);
    await page.getByRole("textbox", { name: /^Display name/ }).fill("E2E Tester");
    await page.getByRole("button", { name: "Submit review" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Thanks!" })).toBeVisible();

    await openReviews(page, "orchard-slash");
    const review = page.getByRole("listitem").filter({ hasText: marker });
    await expect(review).toBeVisible();
    await expect(review).toContainText("E2E Tester");
  });

  test("client validation: a rating is required", async ({ page }) => {
    await openReviews(page, "orchard-slash");
    await page.getByRole("button", { name: "Submit review" }).click();
    await expect(page.getByText("Choose a rating from 1 to 5 stars.")).toBeVisible();
  });

  test("honeypot submissions are silently dropped", async ({ api, page }) => {
    const marker = `spam-bot-${uniqueSuffix()}`;
    const res = await api.post("/api/v1/games/orchard-slash/reviews", { data: { rating: 1, comment: marker, website: "https://spam.example" } });
    expect(res.status()).toBe(200);
    expect(await jsonOf<{ status: string }>(res)).toEqual({ status: "pending" });

    const list = await jsonOf<{ items: { comment: string | null }[] }>(await api.get("/api/v1/games/orchard-slash/reviews?limit=50"));
    expect(list.items.some((r) => r.comment?.includes(marker))).toBe(false);
    await openReviews(page, "orchard-slash");
    await expect(page.getByText(marker)).toHaveCount(0);
  });

  test("after too many reviews the form shows the rate-limit message", async ({ page }) => {
    await openReviews(page, "crystal-cascade");
    // public.rating allows 10 per hour per IP and per anonymous id; use them up
    // with this browser's own cookie and IP.
    for (let i = 0; i < 10; i++) {
      const r = await page.request.post("/api/v1/games/crystal-cascade/reviews", {
        data: { rating: (i % 5) + 1, website: "" },
        headers: { origin: appOrigin() },
      });
      expect(r.status(), `request ${i + 1}`).toBe(200);
    }
    const direct = await page.request.post("/api/v1/games/crystal-cascade/reviews", { data: { rating: 3, website: "" }, headers: { origin: appOrigin() } });
    expect(direct.status()).toBe(429);
    expect(Number(direct.headers()["retry-after"])).toBeGreaterThan(0);

    await chooseStars(page, 5);
    await page.getByRole("button", { name: "Submit review" }).click();
    await expect(page.getByRole("alert")).toContainText(/You're doing that too often\. Try again in \d+ (seconds|minutes)\./);
  });
});
