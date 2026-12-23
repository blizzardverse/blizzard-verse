import { parseMonetizationEnv } from "@/config/monetization";
import { describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";
import { NextRequest } from "next/server";
import { reviewStatsDelta } from "@/server/services/reviews/stats";
import { toAdSlotDTO } from "@/server/services/ads/public";
import { mergeSettings, DEFAULT_SETTINGS } from "@/server/services/settings";
import { sniffImage, sniffMismatch } from "@/server/services/packages/sniff";
import { isSuspiciousReview } from "@/server/services/reviews/submit";
import { toGameCard, launchFor } from "@/server/services/games/mappers";
import { boundedDuration, MAX_SESSION_MS } from "@/server/services/analytics/ingest";
import type { AdPlacementDoc, GameDoc } from "@/server/models/types";
import { PNG_1PX } from "../helpers/zip-writer";
import { GET as cronGET } from "@/app/api/cron/[job]/route";

describe("review stats deltas", () => {
  it("only counts visible reviews and applies updates exactly", () => {
    expect(reviewStatsDelta(null, { rating: 4, status: "visible" })).toEqual({ sum: 4, count: 1 });
    expect(reviewStatsDelta(null, { rating: 4, status: "pending" })).toEqual({ sum: 0, count: 0 });
    expect(reviewStatsDelta({ rating: 4, status: "visible" }, { rating: 2, status: "visible" })).toEqual({ sum: -2, count: 0 });
    expect(reviewStatsDelta({ rating: 4, status: "visible" }, { rating: 5, status: "pending" })).toEqual({ sum: -4, count: -1 });
    expect(reviewStatsDelta({ rating: 3, status: "pending" }, { rating: 3, status: "visible" })).toEqual({ sum: 3, count: 1 });
    expect(reviewStatsDelta({ rating: 3, status: "visible" }, null)).toEqual({ sum: -3, count: -1 });
  });
  it("marks link/profanity reviews as suspicious", () => {
    expect(isSuspiciousReview("buy coins at www.x.com", null)).toBe(true);
    expect(isSuspiciousReview("fun game", "shithead")).toBe(true);
    expect(isSuspiciousReview("fun game", "Ana")).toBe(false);
  });
});

describe("ad slot DTOs", () => {
  const base: AdPlacementDoc = { _id: new ObjectId(), key: "home_top", name: "x", enabled: true, provider: "house", createdAt: new Date(), updatedAt: new Date() };
  it("allow-lists valid house and adsense configs only", () => {
    expect(toAdSlotDTO({ ...base, house: { imageUrl: "https://cdn.x/a.png", href: "/games", alt: "A" } })).toMatchObject({ provider: "house", href: "/games", skipAfterSeconds: 0 });
    expect(toAdSlotDTO({ ...base, house: { imageUrl: "javascript:alert(1)", href: "/games", alt: "A" } })).toBeNull();
    expect(toAdSlotDTO({ ...base, house: { imageUrl: "https://cdn.x/a.png", href: "javascript:alert(1)", alt: "A" } })).toBeNull();
    // Monetization: the publisher id comes from NEXT_PUBLIC_ADSENSE_PUBLISHER_ID (env wins over the CMS), ads mode must be "enabled".
    const enabled = parseMonetizationEnv({ NEXT_PUBLIC_ADSENSE_PUBLISHER_ID: "ca-pub-1234567890123456", NEXT_PUBLIC_ADS_MODE: "enabled" }, "production").config;
    expect(toAdSlotDTO({ ...base, provider: "adsense", adsense: { client: "ignored", slot: "1234567", format: "auto" }, skipAfterSeconds: 99 }, enabled)).toMatchObject({ provider: "adsense", client: "ca-pub-1234567890123456", skipAfterSeconds: 30 });
    expect(toAdSlotDTO({ ...base, provider: "adsense", adsense: { client: "ca-pub-1234567890123456", slot: "1234567", format: "auto" } }, parseMonetizationEnv({}, "production").config)).toBeNull();
    expect(toAdSlotDTO({ ...base, provider: "adsense", adsense: { client: "evil\"><script>", slot: "1", format: "auto" } }, enabled)).toBeNull();
  });
});

describe("settings merge", () => {
  it("fills nested defaults for partial stored values", () => {
    const s = mergeSettings({ brandName: "X", ads: { enabled: true } } as Partial<typeof DEFAULT_SETTINGS>);
    expect(s.brandName).toBe("X");
    expect(s.ads.enabled).toBe(true);
    expect(s.reviews.requireModeration).toBe(false);
    expect(s.defaultSeo.titleTemplate).toBe(DEFAULT_SETTINGS.defaultSeo.titleTemplate);
  });
});

describe("sniffing", () => {
  it("detects image types and refuses SVG/HTML", () => {
    expect(sniffImage(PNG_1PX)).toBe("png");
    expect(sniffImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpeg");
    expect(sniffImage(Buffer.from("RIFF\0\0\0\0WEBPVP8 "))).toBe("webp");
    expect(sniffMismatch("exe", Buffer.from("MZ"))).toMatch(/not allowed/);
  });
});

describe("game DTO mappers", () => {
  const game = {
    _id: new ObjectId(),
    slug: "g",
    title: "G",
    shortDescription: "s",
    images: { thumbnail: "javascript:alert(1)" },
    categoryId: null,
    devices: ["desktop"],
    stats: { plays: 3, ratingSum: 9, ratingCount: 2, favorites: 0 },
    publishedAt: new Date(),
    flags: { featured: true, trending: false, popular: false, editorsPick: false },
    source: { type: "embed", url: "https://evil.example/" },
  } as unknown as GameDoc;
  it("never leaks unsafe URLs and computes ratings", () => {
    const card = toGameCard(game, new Map());
    expect(card.thumbnail).toBeNull();
    expect(card.rating).toEqual({ average: 4.5, count: 2 });
    expect(card.isNew).toBe(true);
    expect(Object.keys(card).sort()).toEqual(["category", "devices", "flags", "id", "isNew", "plays", "rating", "shortDescription", "slug", "thumbnail", "title"]);
  });
  it("drops embed URLs not in the allowlist", () => {
    expect(launchFor(game, null, ["games.example.com"])).toBeNull();
    expect(launchFor(game, null, ["evil.example"])).toEqual({ kind: "embed", url: "https://evil.example/" });
  });
});

describe("analytics bounds", () => {
  it("caps session durations", () => {
    expect(boundedDuration({ durationMs: 10 * MAX_SESSION_MS })).toBe(MAX_SESSION_MS);
    expect(boundedDuration({ durationMs: -5 })).toBe(0);
    expect(boundedDuration({ durationMs: "100" })).toBe(0);
  });
});

// The block list needs Redis and MongoDB; this test is about the bearer token only.
vi.mock("@/server/security/blocklist", async (original) => ({ ...(await original<object>()), assertNotBlocked: async () => {} }));

describe("cron route auth", () => {
  const call = (auth: string | null, job = "publish-scheduled") =>
    cronGET(new NextRequest(`http://localhost:3000/api/cron/${job}`, { headers: auth ? { authorization: auth } : {} }), { params: Promise.resolve({ job }) });
  it("rejects missing or wrong bearer tokens before doing any work", async () => {
    expect((await call(null)).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    expect((await call(`Basic ${process.env.CRON_SECRET}`)).status).toBe(401);
  });
  it("404s unknown jobs (with a valid token)", async () => {
    expect((await call(`Bearer ${process.env.CRON_SECRET}`, "drop-database")).status).toBe(404);
  });
});
