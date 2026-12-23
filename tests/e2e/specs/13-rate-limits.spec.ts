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

  test("admin login: a burst of sign-ins from one address is refused, also with the right password", async ({ api }) => {
    test.setTimeout(120_000);
    let refused = -1;
    for (let i = 0; i < 24 && refused < 0; i++) {
      // Different unknown accounts: the per-address limit (20 in 15 minutes) and the detection of
      // credential stuffing (many accounts from one address, 403) both watch for exactly this.
      const res = await api.post("/api/auth/login", { data: { email: `ratelimit-${i}-${uniqueSuffix()}@example.test`, password: "Wrong-Password-123" } });
      if (res.status() === 401) continue;
      expect([403, 429]).toContain(res.status());
      refused = i;
    }
    expect(refused).toBeGreaterThanOrEqual(5);
    expect(refused).toBeLessThanOrEqual(20);
    const probe = readCreds().probes[0]!;
    const blocked = await api.post("/api/auth/login", { data: { email: probe.email, password: probe.password } });
    expect([403, 429]).toContain(blocked.status());
    expect(blocked.headers()["set-cookie"]).toBeUndefined();
  });

  test("admin login shows how long to wait after repeated failures", async ({ page, api }) => {
    const email = `ui-rl-${uniqueSuffix()}@example.test`;
    await page.goto("/admin/login");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill("Whatever-12345");
    // Each failure doubles the wait before the next attempt: 0.5, 1, 2 and then 4 seconds.
    for (const wait of [600, 1100, 2200, 0]) {
      expect((await api.post("/api/auth/login", { data: { email, password: "Whatever-12345" } })).status()).toBe(401);
      await page.waitForTimeout(wait);
    }
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toContainText(/Too many attempts\. Try again in \d+ (second|seconds|minute|minutes)\./);
  });
});
