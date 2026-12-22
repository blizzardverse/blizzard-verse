/** Journey 13: rate limits → 429 with Retry-After. Each test has its own client IP. */
import { test, expect, jsonOf, uniqueSuffix } from "../support/fixtures";
import { readCreds } from "../support/creds";

test.describe("journey 13: rate limits", () => {
  test("search suggestions: 60/min per IP, then 429 + Retry-After", async ({ api }) => {
    let limited = null;
    for (let i = 0; i < 70; i++) {
      const res = await api.get(`/api/v1/search/suggest?q=frost${i}`);
      if (res.status() === 429) {
        limited = { i, res };
        break;
      }
      expect(res.status(), `request ${i + 1}`).toBe(200);
    }
    expect(limited, "should be limited after 60 requests").not.toBeNull();
    expect(limited?.i).toBe(60);
    const retryAfter = Number(limited?.res.headers()["retry-after"]);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
    const body = await jsonOf<{ error: { code: string; message: string } }>(limited!.res);
    expect(body.error.code).toBe("rate_limited");
  });

  test("admin login: 20 attempts per IP per 15 min, then 429 (also for valid credentials)", async ({ api }) => {
    test.setTimeout(120_000);
    let first429 = -1;
    for (let i = 0; i < 22; i++) {
      // Different unknown emails so only the per-IP rule can trigger.
      const res = await api.post("/api/auth/login", { data: { email: `ratelimit-${i}-${uniqueSuffix()}@example.test`, password: "Wrong-Password-123" } });
      if (res.status() === 429) {
        first429 = i;
        expect(Number(res.headers()["retry-after"])).toBeGreaterThan(0);
        break;
      }
      expect(res.status()).toBe(401);
    }
    expect(first429).toBe(20);
    const { probe } = readCreds();
    const blocked = await api.post("/api/auth/login", { data: { email: probe.email, password: probe.password } });
    expect(blocked.status()).toBe(429);
    expect(blocked.headers()["set-cookie"]).toBeUndefined();
  });

  test("admin login UI shows a wait message when throttled", async ({ page, api }) => {
    for (let i = 0; i < 20; i++) await api.post("/api/auth/login", { data: { email: `ui-rl-${i}-${uniqueSuffix()}@example.test`, password: "x" } });
    await page.goto("/admin/login");
    await page.getByLabel("Email", { exact: true }).fill("someone@example.test");
    await page.getByLabel("Password", { exact: true }).fill("Whatever-123");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toContainText(/Too many attempts\. Try again in \d+ (seconds|minutes)\./);
  });
});
