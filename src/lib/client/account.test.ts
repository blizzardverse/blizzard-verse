import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accountStore, flush, freshen, join, savedHere, signIn, signOut, signUp } from "./account";
import { createMemoryBackend, readGameSave, setStorageBackend, writeGameSave, type KVBackend } from "./storage";

const GAMES = ["sixer-smash", "frost-2048"];
interface Kept { data: Record<string, unknown>; at: number }
/** Just enough of the server: accounts by name, one save per game, the newer one stays. */
const server = { online: true, who: null as string | null, saves: new Map<string, Map<string, Kept>>() };
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  server.online = true; server.who = null; server.saves.clear();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    if (!server.online) throw new TypeError("offline");
    const method = init.method ?? "GET", body = typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    if (method === "POST") {
      const name = String(body.name);
      if (path === "/api/v1/player") { server.saves.set(name, new Map()); server.who = name; return answer(201, { player: { name, since: "2026-12-25" }, code: "AAAAA-BBBBB-CCCCC-DDDDD" }); }
      if (!server.saves.has(name)) return answer(401, { error: { code: "unauthorized", message: "That name and password don't belong together." } });
      server.who = name;
      return answer(200, { player: { name, since: "2026-12-25" } });
    }
    if (path === "/api/v1/player/session") { server.who = null; return answer(200, { ok: true }); }
    const mine = server.who ? server.saves.get(server.who) : undefined;
    if (!mine) return answer(401, { error: { code: "unauthorized", message: "Please sign in." } });
    const slug = path.split("/saves/")[1];
    if (!slug) return answer(200, { items: [...mine].map(([s, k]) => ({ slug: s, ...k })) });
    const kept = mine.get(slug);
    if (method === "GET") return answer(200, { save: kept ? { slug, ...kept } : null });
    const at = Number(body.at);
    if (kept && kept.at > at) return answer(200, { kept: false });
    mine.set(slug, { data: body.data as Record<string, unknown>, at });
    return answer(200, { kept: true });
  });
});
afterEach(async () => { await flush().catch(() => undefined); setStorageBackend(null); vi.unstubAllGlobals(); });

/** Another phone or computer: its own storage and its own cookie. */
function device() {
  const store: KVBackend = createMemoryBackend();
  let cookie: string | null = null;
  return {
    use() { setStorageBackend(store); server.who = cookie; },
    leave() { cookie = server.who; },
    play(slug: string, data: Record<string, unknown>, at: number) { writeGameSave(slug, data); savedHere(slug, at); },
  };
}
const inAccount = (name: string, slug: string) => server.saves.get(name)?.get(slug)?.data;

describe("saved games and accounts", () => {
  it("stays quiet without an account", async () => {
    const a = device(); a.use();
    a.play("sixer-smash", { best: 90 }, 1000);
    await freshen("sixer-smash");
    expect(accountStore.get()).toEqual({ who: null, owner: null, games: {} });
    expect(readGameSave("sixer-smash")).toEqual({ best: 90 });
  });

  it("moves what was played before into a new account", async () => {
    const a = device(); a.use();
    a.play("sixer-smash", { best: 90, data: { match: "2nd over" } }, 1000);
    expect(await signUp("Ravi", "pw", GAMES)).toMatch(/^AAAAA/);
    expect(inAccount("Ravi", "sixer-smash")).toEqual({ best: 90, data: { match: "2nd over" } });
    expect(server.saves.get("Ravi")?.size).toBe(1);
  });

  it("carries a match from the phone to the computer and back", async () => {
    const phone = device(), pc = device();
    phone.use(); await signUp("Ravi", "pw", GAMES);
    phone.play("sixer-smash", { best: 40, data: { match: "over 7" } }, 2000);
    await flush(); phone.leave();

    pc.use(); await signIn("Ravi", "pw", GAMES);
    expect(readGameSave("sixer-smash")).toEqual({ best: 40, data: { match: "over 7" } });
    pc.play("sixer-smash", { best: 40, data: { match: "over 12" } }, 3000);
    await flush(); pc.leave();

    phone.use();
    expect(readGameSave("sixer-smash")).toMatchObject({ data: { match: "over 7" } });
    await freshen("sixer-smash");
    expect(readGameSave("sixer-smash")).toMatchObject({ data: { match: "over 12" } });
  });

  it("keeps the account's progress at a first sign-in, and the better score", async () => {
    const phone = device(), pc = device();
    phone.use(); await signUp("Ravi", "pw", GAMES);
    phone.play("sixer-smash", { best: 40, data: { match: "over 7" } }, 2000);
    await flush(); phone.leave();

    pc.use(); writeGameSave("sixer-smash", { best: 210, data: { match: null } }); writeGameSave("frost-2048", { best: 5000 });
    await signIn("Ravi", "pw", GAMES);
    expect(readGameSave("sixer-smash")).toEqual({ best: 210, data: { match: "over 7" } });
    expect(inAccount("Ravi", "sixer-smash")).toEqual({ best: 210, data: { match: "over 7" } });
    expect(inAccount("Ravi", "frost-2048")).toEqual({ best: 5000 });
  });

  it("sends what was played offline when the net is back", async () => {
    const a = device(); a.use(); await signUp("Ravi", "pw", GAMES);
    server.online = false;
    a.play("sixer-smash", { best: 77 }, Date.now());
    await expect(flush()).rejects.toThrow();
    await freshen("sixer-smash", 50);
    expect(readGameSave("sixer-smash")).toEqual({ best: 77 });
    server.online = true;
    await freshen("sixer-smash");
    await flush();
    expect(inAccount("Ravi", "sixer-smash")).toEqual({ best: 77 });
  });

  it("does not let an old device overwrite newer progress", async () => {
    const old = device(), now = device();
    old.use(); await signUp("Ravi", "pw", GAMES); server.online = false;
    old.play("sixer-smash", { best: 300, data: { match: "old" } }, 1000);
    await flush().catch(() => undefined); server.online = true; old.leave();
    now.use(); await signIn("Ravi", "pw", GAMES);
    now.play("sixer-smash", { best: 50, data: { match: "new" } }, 9000);
    await flush(); now.leave();
    old.use(); await flush(); // the account keeps the newer one; this device takes it over, with its own better score
    expect(readGameSave("sixer-smash")).toEqual({ best: 300, data: { match: "new" } });
    await flush();
    expect(inAccount("Ravi", "sixer-smash")).toEqual({ best: 300, data: { match: "new" } });
  });

  it("clears the device at sign-out, but not before everything is safe", async () => {
    const a = device(); a.use(); await signUp("Ravi", "pw", GAMES);
    server.online = false;
    a.play("sixer-smash", { best: 12 }, 5000);
    await expect(signOut(GAMES)).rejects.toThrow();
    expect(readGameSave("sixer-smash")).toEqual({ best: 12 });
    server.online = true;
    await signOut(GAMES);
    expect(readGameSave("sixer-smash")).toBeNull();
    expect(accountStore.get().who).toBeNull();
    expect(inAccount("Ravi", "sixer-smash")).toEqual({ best: 12 });
  });

  it("does not mix two players on one device", async () => {
    const a = device(); a.use(); await signUp("Ravi", "pw", GAMES);
    a.play("sixer-smash", { best: 12 }, 5000); await flush();
    server.who = null; // the sign-in ran out
    await freshen("sixer-smash");
    expect(accountStore.get().who).toBeNull();
    await signUp("Meera", "pw", GAMES);
    expect(readGameSave("sixer-smash")).toBeNull();
    expect(inAccount("Meera", "sixer-smash")).toBeUndefined();
    expect(inAccount("Ravi", "sixer-smash")).toEqual({ best: 12 });
  });
});

describe("join", () => {
  it("takes the newer save and the better score", () => {
    expect(join({ best: 1, a: 1 }, { best: 9, a: 2 })).toEqual({ data: { best: 9, a: 1 }, changed: true });
    expect(join({ best: 9 }, { best: 1 })).toEqual({ data: { best: 9 }, changed: false });
    expect(join({ best: 9 }, null)).toEqual({ data: { best: 9 }, changed: false });
  });
});
