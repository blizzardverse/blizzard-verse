import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { integrationDescribe } from "../helpers/mongo";

vi.mock("next/headers", () => import("../helpers/next-headers-mock"));

const available = await integrationDescribe();
const APP = process.env.APP_URL ?? "http://localhost:3000";
type Handler<P> = (req: NextRequest, ctx: { params: Promise<P> }) => Promise<Response>;

describe.skipIf(!available)("player accounts (MongoDB + Redis)", async () => {
  const { jar, resetCookies } = await import("../helpers/next-headers-mock");
  const fx = await import("../helpers/fixtures");
  const { cols } = await import("@/server/db/collections");
  const { anonHash, sha256 } = await import("@/server/security/crypto");
  const { resetLimit } = await import("@/server/security/rate-limit");
  const { clearFailures } = await import("@/server/services/auth/attempts");
  const { forgetIdlePlayers } = await import("@/server/services/players");
  const { MAX_SESSIONS, playerCookieName } = await import("@/server/services/players/session");
  const account = await import("@/app/api/v1/player/route");
  const session = await import("@/app/api/v1/player/session/route");
  const password = await import("@/app/api/v1/player/password/route");
  const saves = await import("@/app/api/v1/player/saves/route");
  const save = await import("@/app/api/v1/player/saves/[slug]/route");

  async function call<P = Record<string, string>>(handler: Handler<P>, method: string, body?: unknown, params?: P, origin: string | null = APP) {
    const headers: Record<string, string> = { ...(origin ? { origin } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) };
    const res = await handler(new NextRequest(`${APP}/api/v1/player`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), { params: Promise.resolve((params ?? {}) as P) });
    return { status: res.status, json: JSON.parse((await res.text()) || "{}") as Record<string, unknown>, headers: res.headers };
  }
  const ipHash = anonHash("ip:untrusted-proxy"), PASS = "sunny six over cover";
  const free = async () => { for (const r of ["auth.player.signup", "auth.player.ip"] as const) await resetLimit(r, ipHash); };
  const freeName = async (key: string) => { await resetLimit("auth.player.account", anonHash(`player:${key}`)); await clearFailures(anonHash(`player:${key}`)); };
  const signUp = (name: string) => call(account.POST, "POST", { name, password: PASS });

  let storageDir = "";
  beforeAll(async () => { ({ storageDir } = await fx.setupIntegrationDb()); });
  afterAll(async () => { await fx.teardownIntegrationDb(storageDir); });
  beforeEach(async () => { resetCookies(); await free(); });

  it("creates an account, keeps only hashes, and signs the browser in", async () => {
    const r = await signUp("  Ravi   Kumar ");
    expect(r.status).toBe(201);
    expect(r.json.player).toMatchObject({ name: "Ravi Kumar" });
    expect(r.json.code).toMatch(/^(?:[A-Z2-9]{5}-){3}[A-Z2-9]{5}$/);
    expect(r.headers.get("cache-control")).toContain("no-store");
    const doc = await (await cols.players()).findOne({ nameKey: "ravikumar" });
    expect(doc?.passwordHash).toMatch(/^\$argon2id\$/);
    const text = JSON.stringify(doc);
    expect(text).not.toContain(PASS);
    expect(text).not.toContain(String(r.json.code));
    const cookie = jar.get(playerCookieName());
    expect(cookie).toBeTruthy();
    expect(await (await cols.playerSessions()).countDocuments({ tokenHash: sha256(cookie!) })).toBe(1);
    expect((await call(account.GET, "GET")).json.player).toMatchObject({ name: "Ravi Kumar" });
  });

  it("refuses taken names, bad names, weak passwords and unknown fields", async () => {
    await signUp("Meera");
    expect(await signUp("ME-ERA")).toMatchObject({ status: 409, json: { error: { fields: { name: expect.stringContaining("taken") } } } });
    expect(await call(account.POST, "POST", { name: "x", password: PASS })).toMatchObject({ status: 422, json: { error: { fields: { name: expect.any(String) } } } });
    for (const weak of ["short", "password123", "aaaaaaaaaaaa"]) expect(await call(account.POST, "POST", { name: "Somebody", password: weak }), weak).toMatchObject({ status: 422, json: { error: { fields: { password: expect.any(String) } } } });
    expect((await call(account.POST, "POST", { name: "Somebody", password: PASS, isAdmin: true })).status).toBe(422);
    expect((await call(account.POST, "POST", { name: { $ne: null }, password: PASS })).status).toBe(422);
    expect(await (await cols.players()).countDocuments({ nameKey: "somebody" })).toBe(0);
  });

  it("only takes requests from this site", async () => {
    expect((await call(account.POST, "POST", { name: "Stranger", password: PASS }, undefined, "https://evil.example")).status).toBe(403);
    await signUp("Origin");
    expect((await call(save.PUT, "PUT", { data: {}, at: 1 }, { slug: "sixer-smash" }, "https://evil.example")).status).toBe(403);
    expect((await call(session.DELETE, "DELETE", undefined, undefined, "https://evil.example")).status).toBe(403);
  });

  it("signs in with any spelling of the name, and says the same for a wrong password and an unknown name", async () => {
    await signUp("Asha");
    resetCookies();
    const wrong = await call(session.POST, "POST", { name: "Asha", password: "not the password" });
    const nobody = await call(session.POST, "POST", { name: "Nobody Here", password: "not the password" });
    expect(wrong.status).toBe(401);
    expect(nobody.json).toEqual(wrong.json);
    expect(jar.size).toBe(0);
    await freeName("asha");
    expect(await call(session.POST, "POST", { name: "asha", password: PASS })).toMatchObject({ status: 200, json: { player: { name: "Asha" } } });
    expect((await call(session.DELETE, "DELETE")).status).toBe(200);
    expect((await call(account.GET, "GET")).json.player).toBeNull();
    expect((await call(saves.GET, "GET")).status).toBe(401);
  });

  it("slows down guessing", async () => {
    await signUp("Target");
    resetCookies();
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) codes.push((await call(session.POST, "POST", { name: "Target", password: `guess number ${i}` })).status);
    expect(codes[0]).toBe(401);
    expect(codes).toContain(429);
  });

  it("limits how many accounts one address can make", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 8; i++) codes.push((await signUp(`Crowd ${i} abc`)).status);
    expect(codes.filter((c) => c === 201)).toHaveLength(6);
    expect(codes.at(-1)).toBe(429);
  });

  it("keeps one save per game, the newest, for its owner only", async () => {
    await signUp("Saver");
    const put = (data: unknown, at: number, slug = "sixer-smash") => call(save.PUT, "PUT", { data, at }, { slug });
    expect(await put({ best: 5, data: { match: { overs: 20 } } }, 2000)).toMatchObject({ status: 200, json: { kept: true } });
    expect(await put({ best: 4 }, 1000)).toMatchObject({ status: 200, json: { kept: false } });
    expect(await put({ best: 6, data: { match: null } }, 3000)).toMatchObject({ json: { kept: true } });
    expect((await call(save.GET, "GET", undefined, { slug: "sixer-smash" })).json.save).toEqual({ slug: "sixer-smash", data: { best: 6, data: { match: null } }, at: 3000 });
    expect((await call(save.GET, "GET", undefined, { slug: "frost-2048" })).json.save).toBeNull();
    expect((await call(saves.GET, "GET")).json.items).toHaveLength(1);
    // operators and dots in a save are only text
    expect((await put({ $set: { admin: true }, "a.b": 1 }, 4000)).status).toBe(200);
    expect((await call(save.GET, "GET", undefined, { slug: "sixer-smash" })).json.save).toMatchObject({ data: { $set: { admin: true }, "a.b": 1 } });
    expect((await put({ x: "y".repeat(33 * 1024) }, 5000)).status).toBe(413);
    expect((await put([1, 2], 5000)).status).toBe(422);
    expect((await put({}, 5000, "no-such-game")).status).toBe(404);
    resetCookies();
    await signUp("Other");
    expect((await call(saves.GET, "GET")).json.items).toEqual([]);
  });

  it("does not let a clock that runs ahead win forever", async () => {
    await signUp("Clock");
    await call(save.PUT, "PUT", { data: { best: 1 }, at: Date.now() + 9e9 }, { slug: "sixer-smash" });
    const { save: s } = (await call(save.GET, "GET", undefined, { slug: "sixer-smash" })).json as { save: { at: number } };
    expect(s.at).toBeLessThan(Date.now() + 61_000);
  });

  it("sets a new password with the recovery code, once, and signs other devices out", async () => {
    const code = String((await signUp("Forgetful")).json.code), old = jar.get(playerCookieName())!;
    resetCookies();
    expect((await call(password.POST, "POST", { name: "Forgetful", code: "AAAAA-AAAAA-AAAAA-AAAAA", next: "a brand new secret" })).status).toBe(401);
    await freeName("forgetful");
    const r = await call(password.POST, "POST", { name: "forgetful", code: code.toLowerCase().replaceAll("-", " "), next: "a brand new secret" });
    expect(r).toMatchObject({ status: 200, json: { player: { name: "Forgetful" } } });
    expect(r.json.code).not.toBe(code);
    expect((await call(account.GET, "GET")).json.player).toMatchObject({ name: "Forgetful" });
    resetCookies(); jar.set(playerCookieName(), old);
    expect((await call(account.GET, "GET")).json.player).toBeNull();
    await freeName("forgetful");
    expect((await call(password.POST, "POST", { name: "Forgetful", code, next: "another new secret" })).status).toBe(401);
    await freeName("forgetful");
    expect((await call(session.POST, "POST", { name: "Forgetful", password: "a brand new secret" })).status).toBe(200);
  });

  it("changes the password only with the current one", async () => {
    await signUp("Changer");
    expect(await call(password.POST, "POST", { current: "wrong", next: "a brand new secret" })).toMatchObject({ status: 422, json: { error: { fields: { current: expect.any(String) } } } });
    expect((await call(password.POST, "POST", { current: PASS, next: "a brand new secret" })).status).toBe(200);
    expect((await call(account.GET, "GET")).json.player).toMatchObject({ name: "Changer" });
  });

  it("keeps a limited number of sign-ins", async () => {
    await signUp("Many");
    const id = (await (await cols.players()).findOne({ nameKey: "many" }))!._id;
    for (let i = 0; i < MAX_SESSIONS + 2; i++) { await freeName("many"); await free(); resetCookies(); await call(session.POST, "POST", { name: "Many", password: PASS }); }
    expect(await (await cols.playerSessions()).countDocuments({ playerId: id })).toBe(MAX_SESSIONS);
    expect((await call(account.GET, "GET")).json.player).toMatchObject({ name: "Many" });
  });

  it("deletes an account with everything in it, by hand or after two years", async () => {
    await signUp("Leaver");
    await call(save.PUT, "PUT", { data: { best: 1 }, at: 1 }, { slug: "sixer-smash" });
    const id = (await (await cols.players()).findOne({ nameKey: "leaver" }))!._id;
    expect((await call(account.DELETE, "DELETE", { password: "wrong" })).status).toBe(422);
    expect((await call(account.DELETE, "DELETE", { password: PASS })).status).toBe(200);
    expect(jar.has(playerCookieName())).toBe(false);
    for (const c of [await cols.playerSaves(), await cols.playerSessions()]) expect(await c.countDocuments({ playerId: id })).toBe(0);
    expect(await (await cols.players()).countDocuments({ _id: id })).toBe(0);

    await signUp("Sleeper"); await signUp("Awake");
    await (await cols.players()).updateOne({ nameKey: "sleeper" }, { $set: { lastSeenAt: new Date(Date.now() - 731 * 86_400_000) } });
    expect(await forgetIdlePlayers()).toEqual({ removed: 1 });
    expect(await (await cols.players()).countDocuments({ nameKey: { $in: ["sleeper", "awake"] } })).toBe(1);
  });
});
