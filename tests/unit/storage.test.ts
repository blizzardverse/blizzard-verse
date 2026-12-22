import { afterAll, describe, expect, it } from "vitest";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gameAssetUrl, isSafeKey, LocalStorageDriver, mediaUrl, UnsafeKeyError } from "@/server/storage";
import { parseListKeys } from "@/server/storage/s3";

const dirs: string[] = [];
afterAll(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true });
});

describe("storage keys", () => {
  it.each(["games/abc/index.html", "media/2026/01/x.webp", "games/a/sub dir/file name.js"])("%s is safe", (k) => expect(isSafeKey(k)).toBe(true));
  it.each(["", "/abs", "../x", "games/../../etc/passwd", "a//b", "a/./b", "a\\b", "a\u0000b", "a/b/", "x:y", " lead"])("%s is unsafe", (k) => expect(isSafeKey(k)).toBe(false));
});

describe("LocalStorageDriver", () => {
  it("writes, reads, deletes by prefix and reports stats inside the root", async () => {
    const root = await mkdtemp(join(tmpdir(), "bv-store-"));
    dirs.push(root);
    const s = new LocalStorageDriver(root);
    await s.put("games/p1/index.html", Buffer.from("<h1>hi</h1>"), { contentType: "text/html" });
    await s.put("games/p1/js/a.js", Buffer.from("1"), { contentType: "text/javascript" });
    await s.put("games/p2/index.html", Buffer.from("x"), { contentType: "text/html" });
    expect((await s.get("games/p1/index.html"))?.toString()).toBe("<h1>hi</h1>");
    expect(await s.get("games/missing.html")).toBeNull();
    expect(await s.stats()).toEqual({ objects: 3, bytes: 13 });
    expect(await s.deletePrefix("games/p1/")).toBe(2);
    expect(await s.get("games/p1/js/a.js")).toBeNull();
    expect(await readdir(join(root, "games"))).toEqual(["p2"]);
  });

  it("rejects traversal and unsafe prefixes", async () => {
    const root = await mkdtemp(join(tmpdir(), "bv-store-"));
    dirs.push(root);
    const s = new LocalStorageDriver(root);
    await expect(s.put("../escape.txt", Buffer.from("x"), { contentType: "text/plain" })).rejects.toThrow(UnsafeKeyError);
    await expect(s.get("games/../../etc/passwd")).rejects.toThrow(UnsafeKeyError);
    await expect(s.deletePrefix("games")).rejects.toThrow(UnsafeKeyError);
    await expect(s.deletePrefix("../")).rejects.toThrow(UnsafeKeyError);
  });
});

describe("public URLs", () => {
  it("maps games/ and media/ keys onto their public bases with encoding", () => {
    expect(gameAssetUrl("games/abc123/", "index.html")).toBe(`${process.env.GAME_ORIGIN}/abc123/index.html`);
    expect(gameAssetUrl("games/abc123/", "sub dir/a#b.js")).toBe(`${process.env.GAME_ORIGIN}/abc123/sub%20dir/a%23b.js`);
    expect(mediaUrl("media/2026/01/x.webp")).toBe(`${process.env.MEDIA_PUBLIC_URL}/2026/01/x.webp`);
  });
  it("parses S3 ListObjectsV2 keys", () => {
    expect(parseListKeys("<ListBucketResult><Contents><Key>games/a/x&amp;y.js</Key></Contents><Contents><Key>games/a/b.js</Key></Contents></ListBucketResult>")).toEqual(["games/a/x&y.js", "games/a/b.js"]);
  });
});
