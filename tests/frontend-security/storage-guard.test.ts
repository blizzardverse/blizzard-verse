import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryBackend, prefsStore, rawGet, rawSet, readGameSave, setStorageBackend, storageViolation, writeGameSave } from "@/lib/client/storage";

afterEach(() => setStorageBackend(null));

const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJlLXZhbHVl";

describe("storage credential guard", () => {
  it.each(["token", "accessToken", "csrf", "x-csrf", "session", "sessionId", "password", "authState", "api_key", "jwt", "my-secret"])("refuses key %s", (k) => {
    setStorageBackend(createMemoryBackend());
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(rawSet(k, "1")).toBe(false);
    expect(rawGet(k)).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("refused"));
    warn.mockRestore();
  });

  it("refuses JWT-like, bearer and private-key values even under harmless keys", () => {
    expect(storageViolation("nickname", JWT)).toMatch(/JWT/);
    expect(storageViolation("prefs", JSON.stringify({ t: `Bearer ${"a".repeat(30)}` }))).toMatch(/bearer/);
    expect(storageViolation("x", "-----BEGIN PRIVATE KEY-----")).toMatch(/private key/);
    setStorageBackend(createMemoryBackend());
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(writeGameSave("g1", { stolen: JWT })).toBe(false);
    warn.mockRestore();
  });

  it("allows the real player stores", () => {
    for (const k of ["favorites", "recent", "achievements", "scores", "prefs", "nickname", "consent", "dismissed", "save:65f0c0ffee"]) expect(storageViolation(k, "[]")).toBeNull();
  });
});

describe("storage reads are pollution-safe", () => {
  it("drops __proto__ from stored JSON", () => {
    const mem = createMemoryBackend();
    setStorageBackend(mem);
    mem.setItem("bv:v1:prefs", '{"__proto__":{"polluted":1},"sound":"off"}');
    expect(prefsStore.get()).toEqual({ sound: "off", motion: "system", graphics: "auto" });
    mem.setItem("bv:v1:save:g", '{"__proto__":{"polluted":1},"level":2}');
    expect(readGameSave("g")).toEqual({ level: 2 });
    expect(Reflect.get({}, "polluted")).toBeUndefined();
  });

  it("resets over-deep stored values", () => {
    const mem = createMemoryBackend();
    setStorageBackend(mem);
    mem.setItem("bv:v1:save:g", "[".repeat(200) + "]".repeat(200));
    expect(readGameSave("g")).toBeNull();
  });
});
