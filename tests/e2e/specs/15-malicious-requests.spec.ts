/**
 * Journey 15: malicious requests are rejected safely: NoSQL operators,
 * oversized bodies (413), bad JSON (400), stored XSS, open redirects, SSRF via
 * the admin URL checker, IDOR on score sessions, unpublished slugs.
 */
import { test, expect, jsonOf, uniqueSuffix } from "../support/fixtures";
import { appOrigin, appUrl } from "../support/env";
import { storageStatePath } from "../support/creds";
import { createDraftGame } from "../support/admin";

test.describe("journey 15: malicious input", () => {
  test("NoSQL operator payloads are rejected by validation, never executed", async ({ api }) => {
    const login = await api.post("/api/auth/login", { data: { email: { $gt: "" }, password: { $gt: "" } } });
    expect(login.status()).toBe(422);
    expect(login.headers()["set-cookie"]).toBeUndefined();

    const review = await api.post("/api/v1/games/frost-2048/reviews", { data: { rating: { $gt: 0 }, website: "" } });
    expect(review.status()).toBe(422);

    const extraKey = await api.post("/api/v1/games/by-ids", { data: { ids: [], $where: "sleep(1000)" } });
    expect(extraKey.status()).toBe(422);

    const byIds = await api.post("/api/v1/games/by-ids", { data: { ids: [{ $ne: null }] } });
    expect(byIds.status()).toBe(422);

    for (const path of ["/api/v1/search/suggest?q[$ne]=x", "/api/v1/games?category[$ne]=x&q[$regex]=.*", "/api/v1/games/%7B%22%24ne%22%3A1%7D"]) {
      const res = await api.get(path);
      expect(res.status(), path).toBeGreaterThanOrEqual(400);
      expect(res.status(), path).toBeLessThan(500);
    }
  });

  test("oversized bodies → 413, malformed JSON → 400, wrong content type → 415", async ({ api }) => {
    const big = "x".repeat(20 * 1024);
    expect((await api.post("/api/v1/games/frost-2048/reviews", { data: { rating: 5, comment: big, website: "" } })).status()).toBe(413);
    expect((await api.post("/api/auth/login", { data: { email: "a@b.c", password: big } })).status()).toBe(413);

    const bad = await api.post("/api/auth/login", { data: Buffer.from('{"email": "a@b.c", "password": '), headers: { "content-type": "application/json" } });
    expect(bad.status()).toBe(400);
    expect((await jsonOf<{ error: { code: string } }>(bad)).error.code).toBe("bad_request");
    expect(await bad.text()).not.toMatch(/at .*\.(js|ts):\d+/); // no stack traces

    const form = await api.post("/api/auth/login", { form: { email: "a@b.c", password: "x" } });
    expect(form.status()).toBe(415);
  });

  test.describe("signed-in admin", () => {
    test.use({ storageState: storageStatePath("owner") });

    test("XSS payload in a review is shown to the moderator as text, never as HTML", async ({ page, api }) => {
      const marker = `xss-${uniqueSuffix()}`;
      const payload = `<img src=x onerror="window.__xss=1"><script>window.__xss=2</script><b>${marker}</b>`;
      const dialogs: string[] = [];
      page.on("dialog", (d) => { dialogs.push(d.message()); void d.dismiss(); });
      const res = await api.post("/api/v1/games/frostbite-sweeper/reviews", { data: { rating: 3, comment: payload, website: "" } });
      expect(res.status()).toBe(200);
      await page.goto("/admin/reviews?status=");
      const shown = page.getByText(marker, { exact: false }).first();
      await expect(shown).toBeVisible();
      await expect(shown).toContainText("<b>"); // the tags are readable text
      expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
      expect(dialogs).toEqual([]);
    });

    test("open redirects via ?next= stay on this site", async ({ page }) => {
      for (const next of ["https://evil.example/", "//evil.example/x", "/\\evil.example", "javascript:alert(1)", "/api/admin/users"]) {
        await page.goto(`/admin/login?next=${encodeURIComponent(next)}`);
        const url = new URL(page.url());
        expect(url.origin, next).toBe(appOrigin());
        expect(url.pathname, next).toMatch(/^\/admin(\/|$)/);
        expect(url.pathname, next).not.toMatch(/^\/api\//);
      }
    });

    test("SSRF: the admin URL checker refuses private, loopback and metadata addresses", async ({ adminApi }) => {
      const owner = await adminApi("owner");
      for (const url of [
        "http://127.0.0.1:3100/games/",
        "https://127.0.0.1/",
        "https://localhost/",
        "https://169.254.169.254/latest/meta-data/",
        "https://10.0.0.1/",
        "https://[::1]/",
        "https://0x7f000001/",
        "file:///etc/passwd",
        "gopher://127.0.0.1:6379/_INFO",
      ]) {
        const res = await owner.post("/api/admin/games/new/check-url", { url });
        expect(res.status(), url).toBe(200);
        const body = await jsonOf<{ ok: boolean; status: number | null; finalUrl: string | null }>(res);
        expect(body, url).toMatchObject({ ok: false, status: null, finalUrl: null });
      }
    });
  });

  test("IDOR: another visitor cannot use my score session", async ({ playwright, clientIp }) => {
    const mk = () => playwright.request.newContext({ baseURL: appUrl(), extraHTTPHeaders: { origin: appOrigin(), "x-forwarded-for": clientIp } });
    const alice = await mk();
    const mallory = await mk();
    const session = await alice.post("/api/v1/games/frost-2048/score-session", { data: {} });
    expect(session.status()).toBe(200);
    const { token } = await jsonOf<{ token: string }>(session);

    const stolen = await mallory.post("/api/v1/games/frost-2048/scores", { data: { token, score: 100, durationMs: 60_000 } });
    expect(stolen.status()).toBe(400);
    expect(await stolen.text()).not.toContain(token);

    // A token for one game is useless for another.
    const otherGame = await alice.post("/api/v1/games/frost-blocks/scores", { data: { token, score: 100, durationMs: 60_000 } });
    expect(otherGame.status()).toBe(400);

    // Tampered token.
    const tampered = await alice.post("/api/v1/games/frost-2048/scores", { data: { token: `${token.slice(0, -4)}AAAA`, score: 100, durationMs: 60_000 } });
    expect(tampered.status()).toBe(400);
    await alice.dispose();
    await mallory.dispose();
  });

  test("IDOR: unpublished games are 404 for the public (page and API)", async ({ adminApi, api, page }) => {
    const owner = await adminApi("owner");
    const id = uniqueSuffix();
    const draft = await createDraftGame(owner, `E2E Secret ${id}`, `e2e-secret-${id}`);
    expect((await page.goto(`/games/${draft.slug}`))?.status()).toBe(404);
    for (const path of [`/api/v1/games/${draft.slug}`, `/api/v1/games/${draft.slug}/reviews`, `/api/v1/games/${draft.slug}/leaderboard`]) {
      expect((await api.get(path)).status(), path).toBe(404);
    }
    expect((await api.post(`/api/v1/games/${draft.slug}/score-session`, { data: {} })).status()).toBe(404);
    const hydrate = await jsonOf<{ items: unknown[] }>(await api.post("/api/v1/games/by-ids", { data: { ids: [draft.id] } }));
    expect(hydrate.items).toEqual([]);
    // Admin preview of a draft is not reachable anonymously.
    await page.goto(`/admin/games/${draft.id}/preview`);
    await expect(page).toHaveURL(/\/admin\/login(\?|$)/);
  });

  test("responses carry security headers", async ({ api }) => {
    const h = (await api.get("/")).headers();
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["content-security-policy"]).toContain("object-src 'none'");
    expect(h["x-frame-options"]?.toUpperCase()).toBe("DENY");
    expect(h["x-content-type-options"]).toBe("nosniff");
    // The admin and the API allow scripts by nonce only.
    expect((await api.get("/admin/login")).headers()["content-security-policy"]).toMatch(/script-src [^;]*'nonce-/);
    // Built-in games may be framed by this site and talk to nobody else.
    const play = (await api.get("/play/frost-2048/index.html")).headers();
    expect(play["content-security-policy"]).toContain("default-src 'none'");
    expect(play["content-security-policy"]).toContain("frame-ancestors 'self'");
  });
});
