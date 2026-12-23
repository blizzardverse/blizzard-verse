/** Journey 6: star ratings, honeypot, rate-limit (429) message, reports. */
import { test, expect, jsonOf, uniqueSuffix } from "../support/fixtures";
import { appOrigin } from "../support/env";

test.describe("journey 6: ratings and reports", () => {
  test("a visitor rates a game with one click", async ({ page }) => {
    await page.goto("/games/orchard-slash");
    const four = page.getByRole("radio", { name: "4 out of 5, Great" });
    const saved = page.waitForResponse((r) => r.url().includes("/games/orchard-slash/reviews") && r.request().method() === "POST");
    await four.click();
    expect((await saved).status()).toBe(200);
    await expect(four).toBeChecked();
    await expect(page.getByText("Thanks for rating")).toBeVisible();
  });

  test("a problem can be reported", async ({ page }) => {
    await page.goto("/games/orchard-slash");
    await page.getByRole("button", { name: "Report a problem" }).click();
    const box = page.getByRole("dialog", { name: "What is wrong with Orchard Slash?" });
    await box.getByLabel("Something else").check();
    await box.getByRole("textbox").fill("E2E report");
    await box.getByRole("button", { name: "Send report" }).click();
    await expect(page.getByText("Report sent")).toBeVisible();
    await expect(box).toBeHidden();
  });

  test("honeypot submissions are silently dropped", async ({ api }) => {
    const marker = `spam-bot-${uniqueSuffix()}`;
    const res = await api.post("/api/v1/games/orchard-slash/reviews", { data: { rating: 1, comment: marker, website: "https://spam.example" } });
    expect(res.status()).toBe(200);
    expect(await jsonOf<{ status: string }>(res)).toEqual({ status: "pending" });
    const list = await jsonOf<{ items: { comment: string | null }[] }>(await api.get("/api/v1/games/orchard-slash/reviews?limit=50"));
    expect(list.items.some((r) => r.comment?.includes(marker))).toBe(false);
  });

  test("after too many ratings the visitor is told when to come back", async ({ page }) => {
    await page.goto("/games/crystal-cascade");
    // public.rating allows 10 per hour; use them up with this browser's own cookie and address.
    for (let i = 0; i < 10; i++) {
      const r = await page.request.post("/api/v1/games/crystal-cascade/reviews", { data: { rating: (i % 5) + 1, website: "" }, headers: { origin: appOrigin() } });
      expect(r.status(), `request ${i + 1}`).toBe(200);
    }
    const direct = await page.request.post("/api/v1/games/crystal-cascade/reviews", { data: { rating: 3, website: "" }, headers: { origin: appOrigin() } });
    expect(direct.status()).toBe(429);
    expect(Number(direct.headers()["retry-after"])).toBeGreaterThan(0);

    await page.getByRole("radio", { name: "5 out of 5, Brilliant" }).click();
    await expect(page.getByText("Your rating wasn’t saved")).toBeVisible();
    await expect(page.getByText(/You're doing that too often\. Try again in \d+ (seconds|minutes)\./)).toBeVisible();
  });
});
