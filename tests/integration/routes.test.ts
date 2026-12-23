import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { NextRequest } from "next/server";
import { integrationDescribe } from "../helpers/mongo";

vi.mock("next/headers", () => import("../helpers/next-headers-mock"));

const available = await integrationDescribe();
const APP = process.env.APP_URL ?? "http://localhost:3000";

type Handler<P> = (req: NextRequest, ctx: { params: Promise<P> }) => Promise<Response>;

describe.skipIf(!available)("route handlers (MongoDB + Redis)", async () => {
  const { jar, resetCookies } = await import("../helpers/next-headers-mock");
  const fx = await import("../helpers/fixtures");
  const { cols } = await import("@/server/db/collections");
  const { hashPassword } = await import("@/server/security/password");
  const { anonHash, sha256 } = await import("@/server/security/crypto");
  const { resetLimit } = await import("@/server/security/rate-limit");
  const { sessionCookieName } = await import("@/server/security/session");
  const { totp } = await import("@/server/services/auth/totp");
  const { emailHash } = await import("@/server/services/auth/login");
  const { clearFailures } = await import("@/server/services/auth/attempts");

  const gamesRoute = await import("@/app/api/v1/games/route");
  const gameRoute = await import("@/app/api/v1/games/[slug]/route");
  const reviewsRoute = await import("@/app/api/v1/games/[slug]/reviews/route");
  const reportsRoute = await import("@/app/api/v1/games/[slug]/reports/route");
  const sessionRoute = await import("@/app/api/v1/games/[slug]/score-session/route");
  const scoresRoute = await import("@/app/api/v1/games/[slug]/scores/route");
  const leaderboardRoute = await import("@/app/api/v1/games/[slug]/leaderboard/route");
  const byIdsRoute = await import("@/app/api/v1/games/by-ids/route");
  const suggestRoute = await import("@/app/api/v1/search/suggest/route");
  const eventsRoute = await import("@/app/api/v1/events/route");
  const loginRoute = await import("@/app/api/auth/login/route");
  const mfaRoute = await import("@/app/api/auth/mfa/route");
  const mfaSetupRoute = await import("@/app/api/auth/mfa/setup/route");
  const mfaEnableRoute = await import("@/app/api/auth/mfa/enable/route");
  const logoutRoute = await import("@/app/api/auth/logout/route");
  const authSessionRoute = await import("@/app/api/auth/session/route");
  const resetRequestRoute = await import("@/app/api/auth/password-reset/request/route");
  const resetConfirmRoute = await import("@/app/api/auth/password-reset/confirm/route");
  const pwChangeRoute = await import("@/app/api/auth/password/change/route");
  const cronRoute = await import("@/app/api/cron/[job]/route");
  const healthRoute = await import("@/app/api/health/route");

  async function call<P = Record<string, string>>(
    handler: Handler<P>,
    method: string,
    path: string,
    opts: { body?: unknown; params?: P; origin?: string | null; headers?: Record<string, string> } = {},
  ): Promise<{ status: number; json: Record<string, unknown> }> {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.origin !== null) headers.origin = opts.origin ?? APP;
    if (opts.body !== undefined) headers["content-type"] = "application/json";
    const req = new NextRequest(`${APP}${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    const res = await handler(req, { params: Promise.resolve((opts.params ?? {}) as P) });
    const text = await res.text();
    return { status: res.status, json: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
  }

  let storageDir = "";
  const ipHash = anonHash("ip:untrusted-proxy");
  const PASSWORD = "Correct-Horse-42";
  const email = "owner@example.test";
  /** A failed login makes the next attempt wait (250 ms and doubling). Tests about something else skip that wait. */
  const skipBackoff = () => clearFailures(emailHash(email));

  beforeAll(async () => {
    ({ storageDir } = await fx.setupIntegrationDb());
    await fx.createGame({ slug: "route-game", title: "Route Game", searchText: "route game" });
    await fx.createGame({ slug: "route-draft", title: "Draft", status: "draft", searchText: "route draft" });
    const role = await (await cols.adminRoles()).findOne({ key: "owner" });
    const now = new Date(Date.now() - 60_000);
    await (await cols.adminUsers()).insertOne({
      _id: new ObjectId(), email, name: "Owner", passwordHash: await hashPassword(PASSWORD), roleId: role!._id, isOwner: true, status: "active",
      mfa: null, passwordChangedAt: now, lastLoginAt: null, failedLogins: 0, lockedUntil: null, createdAt: now, updatedAt: now,
    });
  });
  afterAll(async () => {
    await fx.teardownIntegrationDb(storageDir);
  });
  beforeEach(async () => {
    resetCookies();
    await resetLimit("auth.login.ip", ipHash);
    await resetLimit("auth.login.account", emailHash(email));
    await skipBackoff();
  });

  describe("public API", () => {
    it("lists games and validates queries strictly", async () => {
      const ok = await call(gamesRoute.GET, "GET", "/api/v1/games?sort=newest&pageSize=5");
      expect(ok.status).toBe(200);
      expect((ok.json.items as { slug: string }[]).map((g) => g.slug)).toEqual(["route-game"]);
      expect((await call(gamesRoute.GET, "GET", "/api/v1/games?sort=$where")).status).toBe(422);
      expect((await call(gamesRoute.GET, "GET", "/api/v1/games?status=draft")).status).toBe(422);
      expect((await call(gamesRoute.GET, "GET", "/api/v1/games?pageSize=500")).status).toBe(422);
    });

    it("404s drafts and malformed slugs", async () => {
      expect((await call(gameRoute.GET, "GET", "/api/v1/games/route-game", { params: { slug: "route-game" } })).status).toBe(200);
      expect((await call(gameRoute.GET, "GET", "/api/v1/games/route-draft", { params: { slug: "route-draft" } })).status).toBe(404);
      expect((await call(gameRoute.GET, "GET", "/api/v1/games/x", { params: { slug: "../../etc" } })).status).toBe(404);
      const sug = await call(suggestRoute.GET, "GET", "/api/v1/search/suggest?q=route");
      expect((sug.json.games as { slug: string }[]).map((g) => g.slug)).toEqual(["route-game"]);
    });

    it("rejects cross-site mutations and issues the anon cookie", async () => {
      expect((await call(reviewsRoute.POST, "POST", "/api/v1/games/route-game/reviews", { params: { slug: "route-game" }, body: { rating: 5, website: "" }, origin: "https://evil.example" })).status).toBe(403);
      expect((await call(reviewsRoute.POST, "POST", "/api/v1/games/route-game/reviews", { params: { slug: "route-game" }, body: { rating: 5, website: "" }, origin: null })).status).toBe(403);
      const ok = await call(reviewsRoute.POST, "POST", "/api/v1/games/route-game/reviews", { params: { slug: "route-game" }, body: { rating: 5, comment: "Great", nickname: "Ana", website: "" } });
      expect(ok).toEqual({ status: 200, json: { status: "visible" } });
      expect(jar.get("bv_anon")).toMatch(/^[0-9a-f-]{36}$/);
      const list = await call(reviewsRoute.GET, "GET", "/api/v1/games/route-game/reviews", { params: { slug: "route-game" } });
      expect(list.json.items).toEqual([expect.objectContaining({ rating: 5, comment: "Great", nickname: "Ana" })]);
      expect(Object.keys((list.json.items as Record<string, unknown>[])[0]!).sort()).toEqual(["comment", "createdAt", "id", "nickname", "rating"]);
      expect((await call(reviewsRoute.POST, "POST", "/api/v1/games/route-game/reviews", { params: { slug: "route-game" }, body: { rating: 5, $where: "1" } })).status).toBe(422);
      expect((await call(reportsRoute.POST, "POST", "/api/v1/games/route-game/reports", { params: { slug: "route-game" }, body: { reason: "broken", details: "black screen", website: "" } })).json).toEqual({ received: true });
    });

    it("runs a score session → submit → leaderboard round trip", async () => {
      const s = await call(sessionRoute.POST, "POST", "/x", { params: { slug: "route-game" } });
      expect(s.status).toBe(200);
      const nonce = JSON.parse(Buffer.from(String(s.json.token).split(".")[0]!, "base64url").toString()).n as string;
      await (await cols.scoreSessions()).updateOne({ nonce }, { $set: { startedAt: new Date(Date.now() - 60_000) } });
      const sub = await call(scoresRoute.POST, "POST", "/x", { params: { slug: "route-game" }, body: { token: s.json.token, score: 1200, durationMs: 30_000, nickname: "Bob", stats: { level: 3 } } });
      expect(sub.json).toMatchObject({ accepted: true, status: "accepted", verified: false, rank: 1 });
      const again = await call(scoresRoute.POST, "POST", "/x", { params: { slug: "route-game" }, body: { token: s.json.token, score: 1200, durationMs: 30_000 } });
      expect(again.status).toBe(409);
      const lb = await call(leaderboardRoute.GET, "GET", "/x", { params: { slug: "route-game" } });
      expect(lb.json.items).toEqual([expect.objectContaining({ rank: 1, nickname: "Bob", score: 1200, verified: false })]);
      expect((await call(leaderboardRoute.GET, "GET", "/x?verified=1", { params: { slug: "route-game" } })).json.items).toEqual([]);
    });

    it("ingests events and hydrates favorites", async () => {
      const ev = await call(eventsRoute.POST, "POST", "/api/v1/events", { body: { events: [{ eventId: randomUUID(), name: "game_launch", gameSlug: "route-game" }] } });
      expect(ev).toEqual({ status: 202, json: { accepted: 1, duplicates: 0, ignored: 0 } });
      const game = await (await cols.games()).findOne({ slug: "route-game" });
      const ids = await call(byIdsRoute.POST, "POST", "/api/v1/games/by-ids", { body: { ids: [game!._id.toHexString()] } });
      expect((ids.json.items as { slug: string; plays: number }[])[0]).toMatchObject({ slug: "route-game", plays: 1 });
      expect((await call(byIdsRoute.POST, "POST", "/x", { body: { ids: [{ $ne: null }] } })).status).toBe(422);
    });
  });

  describe("auth", () => {
    const login = (password: string, mail = email) => call(loginRoute.POST, "POST", "/api/auth/login", { body: { email: mail, password } });

    it("uses one generic error for unknown users and wrong passwords", async () => {
      const a = await login("Wrong-Password-1");
      const b = await login(PASSWORD, "nobody@example.test");
      expect(a.status).toBe(401);
      expect(b).toEqual(a);
    });

    it("makes the next attempt wait after a failure, even with the right password", async () => {
      expect((await login("Wrong-Password-1")).status).toBe(401);
      expect((await login(PASSWORD)).status).toBe(429);
      await skipBackoff();
      expect((await login(PASSWORD)).status).toBe(200);
      await call(logoutRoute.POST, "POST", "/api/auth/logout");
    });

    it("logs in, exposes the session with a CSRF token, and logs out server-side", async () => {
      const res = await login(PASSWORD);
      expect(res).toEqual({ status: 200, json: { mfaRequired: false } });
      const token = jar.get(sessionCookieName());
      expect(token).toBeTruthy();
      const s = await call(authSessionRoute.GET, "GET", "/api/auth/session");
      expect(s.status).toBe(200);
      expect(s.json.user).toMatchObject({ email, isOwner: true });
      expect(typeof s.json.csrfToken).toBe("string");
      // Session rotation: a second login replaces the old session.
      await login(PASSWORD);
      expect(await (await cols.adminSessions()).findOne({ tokenHash: sha256(token!) })).toBeNull();
      expect((await call(logoutRoute.POST, "POST", "/api/auth/logout")).status).toBe(200);
      expect(await (await cols.adminSessions()).countDocuments({})).toBe(0);
      expect((await call(authSessionRoute.GET, "GET", "/api/auth/session")).status).toBe(401);
    });

    it("rate limits per account and locks the account after repeated failures", async () => {
      const user = await (await cols.adminUsers()).findOne({ email });
      await (await cols.adminUsers()).updateOne({ _id: user!._id }, { $set: { failedLogins: 9 } });
      expect((await login("Wrong-Password-1")).status).toBe(401);
      const locked = await (await cols.adminUsers()).findOne({ email });
      expect(locked?.lockedUntil?.getTime()).toBeGreaterThan(Date.now());
      await skipBackoff();
      expect((await login(PASSWORD)).status).toBe(401); // locked: even the right password fails, generically
      await (await cols.adminUsers()).updateOne({ _id: user!._id }, { $set: { lockedUntil: null, failedLogins: 0 } });
      for (let i = 0; i < 6; i++) {
        await skipBackoff();
        expect((await login("Wrong-Password-1")).status).toBe(401);
      }
      await skipBackoff();
      expect((await login("Wrong-Password-1")).status).toBe(429); // ninth attempt in the window
      await (await cols.adminUsers()).updateOne({ _id: user!._id }, { $set: { lockedUntil: null, failedLogins: 0 } });
    });

    it("enrols TOTP, requires it at login and rejects replayed codes", async () => {
      await login(PASSWORD);
      const csrf = String((await call(authSessionRoute.GET, "GET", "/api/auth/session")).json.csrfToken);
      expect((await call(mfaSetupRoute.POST, "POST", "/api/auth/mfa/setup", {})).status).toBe(403); // missing CSRF header
      const setup = await call(mfaSetupRoute.POST, "POST", "/api/auth/mfa/setup", { headers: { "x-csrf-token": csrf } });
      const secret = String(setup.json.secret);
      expect(setup.json.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
      expect((await call(mfaEnableRoute.POST, "POST", "/api/auth/mfa/enable", { headers: { "x-csrf-token": csrf }, body: { code: totp(secret) } })).status).toBe(200);
      await call(logoutRoute.POST, "POST", "/api/auth/logout");

      expect((await login(PASSWORD)).json).toEqual({ mfaRequired: true });
      expect((await call(authSessionRoute.GET, "GET", "/api/auth/session")).status).toBe(401); // pending session is not a session
      expect((await call(mfaRoute.POST, "POST", "/api/auth/mfa", { body: { code: "000000" } })).status).toBe(401);
      const next = totp(secret, Date.now() + 30_000);
      expect((await call(mfaRoute.POST, "POST", "/api/auth/mfa", { body: { code: next } })).status).toBe(200);
      expect((await call(authSessionRoute.GET, "GET", "/api/auth/session")).status).toBe(200);
      await call(logoutRoute.POST, "POST", "/api/auth/logout");
      await login(PASSWORD);
      expect((await call(mfaRoute.POST, "POST", "/api/auth/mfa", { body: { code: next } })).status).toBe(401); // replay
      await (await cols.adminUsers()).updateOne({ email }, { $set: { mfa: null } });
    });

    it("password reset: always 200, single-use token, revokes sessions", async () => {
      await login(PASSWORD);
      const unknown = await call(resetRequestRoute.POST, "POST", "/api/auth/password-reset/request", { body: { email: "nobody@example.test" } });
      const known = await call(resetRequestRoute.POST, "POST", "/api/auth/password-reset/request", { body: { email } });
      expect(unknown).toEqual(known);
      expect(known.status).toBe(200);
      expect(await (await cols.passwordResets()).countDocuments({ usedAt: null })).toBe(1);

      const user = await (await cols.adminUsers()).findOne({ email });
      const raw = `test-token-${randomUUID()}`;
      await (await cols.passwordResets()).insertOne({ _id: new ObjectId(), tokenHash: sha256(raw), userId: user!._id, expiresAt: new Date(Date.now() + 600_000), usedAt: null, createdAt: new Date() });
      const NEW = "Fresh-Glacier-77";
      expect((await call(resetConfirmRoute.POST, "POST", "/api/auth/password-reset/confirm", { body: { token: raw, password: NEW } })).status).toBe(200);
      expect((await call(resetConfirmRoute.POST, "POST", "/api/auth/password-reset/confirm", { body: { token: raw, password: NEW } })).status).toBe(400);
      expect(await (await cols.adminSessions()).countDocuments({ userId: user!._id })).toBe(0);
      expect((await login(NEW)).status).toBe(200);

      const csrf = String((await call(authSessionRoute.GET, "GET", "/api/auth/session")).json.csrfToken);
      const change = (next: string) => call(pwChangeRoute.POST, "POST", "/api/auth/password/change", { headers: { "x-csrf-token": csrf }, body: { current: NEW, next } });
      expect((await change("Second-Glacier-88")).json).toMatchObject({ error: { code: "forbidden", fields: { mfa: "enrollment_required" } } }); // the owner has to set up MFA first
      const setup = await call(mfaSetupRoute.POST, "POST", "/api/auth/mfa/setup", { headers: { "x-csrf-token": csrf } });
      expect((await call(mfaEnableRoute.POST, "POST", "/api/auth/mfa/enable", { headers: { "x-csrf-token": csrf }, body: { code: totp(String(setup.json.secret)) } })).status).toBe(200);
      expect((await change(PASSWORD)).status).toBe(422); // recently used
      expect((await change("Second-Glacier-88")).status).toBe(200);
      expect((await call(authSessionRoute.GET, "GET", "/api/auth/session")).status).toBe(200); // rotated session still valid
    });
  });

  describe("ops", () => {
    it("runs cron jobs only with the bearer secret", async () => {
      const ok = await call(cronRoute.GET, "GET", "/api/cron/publish-scheduled", { params: { job: "publish-scheduled" }, headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
      expect(ok.status).toBe(200);
      expect(ok.json.result).toEqual({ published: 0 });
    });
    it("reports health without details", async () => {
      const h = await call(healthRoute.GET, "GET", "/api/health");
      expect(h.status).toBe(200);
      expect(h.json).toMatchObject({ status: "ok", checks: { db: "ok", redis: "ok" } });
      expect(JSON.stringify(h.json)).not.toMatch(/mongodb:|redis:\/\//);
    });
  });
});
