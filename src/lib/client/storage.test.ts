import { afterEach, describe, expect, it } from "vitest";
import {
  createMemoryBackend,
  favoritesStore,
  jsonByteLength,
  MAX_SAVE_BYTES,
  normalizeNickname,
  pruneHistory,
  rawGet,
  readGameSave,
  recordAchievement,
  recordRecent,
  recentStore,
  setStorageBackend,
  toggleFavorite,
  writeGameSave,
  type KVBackend,
} from "./storage";

const DAY = 86_400_000;

afterEach(() => setStorageBackend(null));

describe("storage fallback", () => {
  it("falls back to memory when the backend throws", () => {
    const throwing: KVBackend = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceeded");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };
    setStorageBackend(throwing);
    expect(toggleFavorite({ id: "a1", slug: "frost-2048" }, 1000)).toBe(true);
    expect(favoritesStore.get().map((f) => f.id)).toEqual(["a1"]);
    expect(rawGet("favorites")).toContain("a1");
    expect(toggleFavorite({ id: "a1", slug: "frost-2048" }, 2000)).toBe(false);
    expect(favoritesStore.get()).toEqual([]);
  });

  it("works without window (no localStorage) and resets corrupt data", () => {
    const mem = createMemoryBackend();
    setStorageBackend(mem);
    mem.setItem("bv:v1:recent", "{not json");
    expect(recentStore.get()).toEqual([]);
    mem.setItem("bv:v1:recent", JSON.stringify([{ id: "x", slug: "y", at: 1 }, { bogus: true }, "nope"]));
    expect(recentStore.get()).toEqual([{ id: "x", slug: "y", at: 1 }]);
  });

  it("returns a stable snapshot while the raw value is unchanged", () => {
    setStorageBackend(createMemoryBackend());
    toggleFavorite({ id: "a", slug: "a" }, 1);
    expect(favoritesStore.get()).toBe(favoritesStore.get());
  });

  it("uses versioned keys", () => {
    const mem = createMemoryBackend();
    setStorageBackend(mem);
    toggleFavorite({ id: "a", slug: "a" }, 1);
    expect(mem.getItem("bv:v1:favorites")).not.toBeNull();
  });
});

describe("history retention", () => {
  it("drops entries older than the retention window, dedupes and sorts newest first", () => {
    const now = 100 * DAY;
    const list = [
      { id: "old", at: now - 31 * DAY },
      { id: "a", at: now - 2 * DAY },
      { id: "b", at: now - 1 * DAY },
      { id: "a", at: now - 5 * DAY },
    ];
    expect(pruneHistory(list, now, 30, 10).map((e) => `${e.id}@${(now - e.at) / DAY}`)).toEqual(["b@1", "a@2"]);
  });

  it("caps the list length and ignores far-future timestamps", () => {
    const now = 10 * DAY;
    const list = Array.from({ length: 10 }, (_, i) => ({ id: String(i), at: now - i }));
    list.push({ id: "future", at: now + 5 * DAY });
    const out = pruneHistory(list, now, 30, 3);
    expect(out.map((e) => e.id)).toEqual(["0", "1", "2"]);
  });

  it("retention 0 keeps everything (no expiry)", () => {
    expect(pruneHistory([{ id: "a", at: 1 }], 1000 * DAY, 0, 5)).toHaveLength(1);
  });

  it("recordRecent moves a replayed game to the front", () => {
    setStorageBackend(createMemoryBackend());
    recordRecent({ id: "a", slug: "a" }, 30, 1000);
    recordRecent({ id: "b", slug: "b" }, 30, 2000);
    recordRecent({ id: "a", slug: "a" }, 30, 3000);
    expect(recentStore.get().map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("records each achievement only once", () => {
    setStorageBackend(createMemoryBackend());
    const rec = { gameId: "g", slug: "s", gameTitle: "T", id: "first", name: "First", at: 5 };
    expect(recordAchievement(rec, 30)).toBe(true);
    expect(recordAchievement({ ...rec, at: 6 }, 30)).toBe(false);
  });
});

describe("game saves", () => {
  it("stores saves up to 32KB and rejects larger ones", () => {
    setStorageBackend(createMemoryBackend());
    expect(writeGameSave("g1", { level: 3 })).toBe(true);
    expect(readGameSave("g1")).toEqual({ level: 3 });
    expect(writeGameSave("g1", { blob: "x".repeat(MAX_SAVE_BYTES) })).toBe(false);
    expect(readGameSave("g1")).toEqual({ level: 3 });
  });

  it("measures UTF-8 bytes", () => {
    expect(jsonByteLength("é")).toBe(4); // quotes + 2 bytes
    expect(jsonByteLength(undefined)).toBeNull();
  });
});

describe("nickname", () => {
  it("normalizes and validates", () => {
    expect(normalizeNickname("  Ice   Queen ")).toBe("Ice Queen");
    expect(normalizeNickname("")).toBeNull();
    expect(normalizeNickname("<script>")).toBeNull();
    expect(normalizeNickname("x".repeat(25))).toBeNull();
  });
});
