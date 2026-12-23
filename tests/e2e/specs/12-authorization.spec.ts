/**
 * Journey 12: unauthorized access. Anonymous admin API → 401, admin pages
 * redirect to login, limited editor → 403 on publish, CSRF missing/forged →
 * 403, cross-origin Origin → 403.
 */
import { test, expect, jsonOf, uniqueSuffix } from "../support/fixtures";
import { appUrl } from "../support/env";
import { ADMIN_UA, storageStatePath } from "../support/creds";
import { createDraftGame } from "../support/admin";

const ADMIN_GETS = ["/api/admin/games", "/api/admin/dashboard", "/api/admin/categories", "/api/admin/users", "/api/admin/settings", "/api/admin/audit-logs", "/api/admin/homepage"];

test.describe("journey 12: authorization", () => {
  test("anonymous GET and POST to /api/admin/* → 401", async ({ api }) => {
    for (const path of ADMIN_GETS) {
      const res = await api.get(path);
      expect(res.status(), path).toBe(401);
      expect((await jsonOf<{ error: { code: string } }>(res)).error.code).toBe("unauthorized");
    }
    for (const [method, path] of [
      ["POST", "/api/admin/categories"],
      ["POST", "/api/admin/games"],
      ["PUT", "/api/admin/homepage"],
      ["POST", "/api/admin/games/000000000000000000000000/status"],
      ["DELETE", "/api/admin/games/000000000000000000000000"],
    ] as const) {
      const res = await api.fetch(path, { method, data: {}, headers: { "x-csrf-token": "anything" } });
      expect(res.status(), `${method} ${path}`).toBe(401);
    }
    expect((await api.get("/api/auth/session")).status()).toBe(401);
  });

  test("admin pages redirect anonymous visitors to the login page", async ({ page }) => {
    for (const path of ["/admin", "/admin/dashboard", "/admin/games", "/admin/games/new", "/admin/homepage", "/admin/admin-users"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/admin\/login(\?|$)/);
    }
  });

  test("limited editor: can edit but gets 403 on publish (API and UI)", async ({ adminApi, browser }) => {
    const owner = await adminApi("owner");
    const editor = await adminApi("editor");
    const id = uniqueSuffix();
    const game = await createDraftGame(owner, `E2E Perm ${id}`, `e2e-perm-${id}`);

    const publish = await editor.post(`/api/admin/games/${game.id}/status`, { action: "publish" });
    expect(publish.status()).toBe(403);
    expect((await jsonOf<{ error: { code: string } }>(publish)).error.code).toBe("forbidden");
    expect((await editor.get("/api/admin/users")).status()).toBe(403);
    expect((await editor.get("/api/admin/audit-logs")).status()).toBe(403);
    // Allowed: games.write.
    expect((await editor.get(`/api/admin/games`)).status()).toBe(200);

    const ctx = await browser.newContext({ baseURL: appUrl(), userAgent: ADMIN_UA, storageState: storageStatePath("editor") });
    const page = await ctx.newPage();
    await page.goto(`/admin/games/${game.id}/edit`);
    const status = page.getByRole("region", { name: "Status", exact: true });
    await expect(status).toBeVisible();
    await expect(status.getByRole("button", { name: "Publish now" })).toHaveCount(0);
    await page.goto("/admin/admin-users");
    await expect(page.getByRole("heading", { level: 1, name: "You don't have access to this page" })).toBeVisible();
    await ctx.close();
  });

  test("CSRF: missing or forged token and cross-origin Origin → 403", async ({ adminApi }) => {
    const owner = await adminApi("owner");
    const body = { name: `E2E CSRF ${uniqueSuffix()}`, slug: `e2e-csrf-${uniqueSuffix()}`, description: "", icon: null, artwork: null, visible: true, seo: { title: null, description: null, canonicalUrl: null, ogImage: null, noindex: false } };

    const missing = await owner.request.post("/api/admin/categories", { data: body });
    expect(missing.status()).toBe(403);
    expect((await jsonOf<{ error: { code: string } }>(missing)).error.code).toBe("csrf_failed");

    const forged = await owner.request.post("/api/admin/categories", { data: body, headers: { "x-csrf-token": "forged-token-value-1234567890" } });
    expect(forged.status()).toBe(403);

    const crossOrigin = await owner.post("/api/admin/categories", body, { origin: "https://evil.example" });
    expect(crossOrigin.status()).toBe(403);
    expect((await jsonOf<{ error: { code: string } }>(crossOrigin)).error.code).toBe("csrf_failed");

    const nullOrigin = await owner.post("/api/admin/categories", body, { origin: "null" });
    expect(nullOrigin.status()).toBe(403);

    // Same request with the real token and origin succeeds.
    const ok = await owner.post("/api/admin/categories", body);
    expect(ok.status(), await ok.text()).toBeLessThan(300);
  });

  test("public mutations reject cross-site requests", async ({ playwright, clientIp }) => {
    const evil = await playwright.request.newContext({ baseURL: appUrl(), extraHTTPHeaders: { origin: "https://evil.example", "x-forwarded-for": clientIp } });
    expect((await evil.post("/api/v1/games/frost-2048/reviews", { data: { rating: 5, website: "" } })).status()).toBe(403);
    expect((await evil.post("/api/auth/login", { data: { email: "a@b.c", password: "x" } })).status()).toBe(403);
    await evil.dispose();
    const noOrigin = await playwright.request.newContext({ baseURL: appUrl(), extraHTTPHeaders: { "x-forwarded-for": clientIp } });
    expect((await noOrigin.post("/api/v1/games/frost-2048/score-session", { data: {} })).status()).toBe(403);
    await noOrigin.dispose();
  });
});
