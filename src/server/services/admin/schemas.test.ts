import { describe, expect, it } from "vitest";
import {
  adPlacementInputSchema,
  auditQuerySchema,
  bannerInputSchema,
  categoryInputSchema,
  collectionInputSchema,
  gameEditSchema,
  gameListQuerySchema,
  gameStatusActionSchema,
  homepageDraftSchema,
  menuInputSchema,
  roleInputSchema,
  settingsSchema,
  seoDefaultsSchema,
  userCreateSchema,
  userUpdateSchema,
} from "./schemas";

const ID = "65a1b2c3d4e5f60718293a4b";

describe("strict bodies", () => {
  it("reject unknown keys and operator injection", () => {
    expect(categoryInputSchema.safeParse({ name: "Puzzle", slug: "puzzle", $where: "1" }).success).toBe(false);
    expect(collectionInputSchema.safeParse({ name: "X", slug: "x", gameIds: [{ $ne: null }] }).success).toBe(false);
    expect(userUpdateSchema.safeParse({ action: "role", roleId: { $gt: "" } }).success).toBe(false);
  });
});

describe("slugs and links", () => {
  it("normalizes and validates slugs", () => {
    expect(categoryInputSchema.parse({ name: "Puzzle", slug: " Puzzle " }).slug).toBe("puzzle");
    expect(categoryInputSchema.safeParse({ name: "P", slug: "bad slug" }).success).toBe(false);
    expect(categoryInputSchema.safeParse({ name: "P", slug: "a--b" }).success).toBe(false);
  });
  it("menus only accept internal paths or https URLs", () => {
    expect(menuInputSchema.safeParse({ items: [{ label: "Games", href: "/games" }, { label: "X", href: "https://x.com/bv" }] }).success).toBe(true);
    for (const href of ["javascript:alert(1)", "//evil.com", "http://insecure.example", "data:text/html,x", "https://u:p@x.com"]) {
      expect(menuInputSchema.safeParse({ items: [{ label: "L", href }] }).success).toBe(false);
    }
  });
  it("banner links need both label and href, and end after start", () => {
    const base = { name: "B", kind: "announcement", message: "Hi" };
    expect(bannerInputSchema.safeParse({ ...base, linkLabel: "Go" }).success).toBe(false);
    expect(bannerInputSchema.safeParse({ ...base, startsAt: "2026-01-02T00:00:00Z", endsAt: "2026-01-01T00:00:00Z" }).success).toBe(false);
    expect(bannerInputSchema.safeParse({ ...base, linkLabel: "Go", linkHref: "/games" }).success).toBe(true);
  });
});

describe("homepage", () => {
  const section = { id: "abcdef12-3456", type: "custom_games", title: "Picks", visible: true, limit: 8, gameIds: [ID] };
  it("accepts a valid draft", () => {
    expect(homepageDraftSchema.safeParse({ sections: [section] }).success).toBe(true);
  });
  it("requires type-specific references and safe CTAs", () => {
    expect(homepageDraftSchema.safeParse({ sections: [{ ...section, gameIds: [] }] }).success).toBe(false);
    expect(homepageDraftSchema.safeParse({ sections: [{ ...section, type: "collection", gameIds: [] }] }).success).toBe(false);
    expect(homepageDraftSchema.safeParse({ sections: [{ ...section, ctaLabel: "All", ctaHref: "javascript:x" }] }).success).toBe(false);
    expect(homepageDraftSchema.safeParse({ sections: [section, section] }).success).toBe(false);
  });
});

describe("games", () => {
  const game = {
    title: "Frost 2048",
    slug: "frost-2048",
    shortDescription: "Slide tiles.",
    devices: ["desktop"],
    aspectRatio: "1:1",
    minViewport: { width: 320, height: 320 },
    capabilities: { restart: true, mute: true, save: false },
    scoring: { enabled: true, maxScore: 100000, maxScorePerSecond: 500, minDurationMs: 1000, lowerIsBetter: false, replay: "2048-v1" },
    source: { type: "package", url: null },
    images: { thumbnail: null, banner: null, icon: null },
    flags: { featured: false, trending: false, popular: false, editorsPick: false },
    editorialPriority: 0,
  };
  it("accepts a package game and requires URLs for embeds", () => {
    expect(gameEditSchema.safeParse(game).success).toBe(true);
    expect(gameEditSchema.safeParse({ ...game, source: { type: "embed", url: null } }).success).toBe(false);
  });
  it("rejects duplicate achievement ids", () => {
    const a = { id: "win", name: "Win", description: "" };
    expect(gameEditSchema.safeParse({ ...game, achievements: [a, a] }).success).toBe(false);
  });
  it("schedule requires a future time", () => {
    expect(gameStatusActionSchema.safeParse({ action: "schedule" }).success).toBe(false);
    expect(gameStatusActionSchema.safeParse({ action: "schedule", publishAt: "2001-01-01T00:00:00Z" }).success).toBe(false);
    expect(gameStatusActionSchema.safeParse({ action: "schedule", publishAt: new Date(Date.now() + 3_600_000).toISOString() }).success).toBe(true);
  });
  it("list query falls back safely on junk", () => {
    const q = gameListQuerySchema.parse({ status: "nope", sort: "$where", page: "-3", pageSize: "100000", category: "x" });
    expect(q).toMatchObject({ status: undefined, sort: "updated", page: 1, pageSize: 20, category: undefined });
  });
});

describe("system", () => {
  it("roles only contain known permissions and are deduped", () => {
    expect(roleInputSchema.safeParse({ key: "mod", name: "Mod", permissions: ["root"] }).success).toBe(false);
    expect(roleInputSchema.parse({ key: "mod", name: "Mod", permissions: ["audit.read", "audit.read"] }).permissions).toEqual(["audit.read"]);
  });
  it("user create validates email and role id", () => {
    expect(userCreateSchema.safeParse({ name: "A", email: "nope", roleId: ID, passwordMode: "generate" }).success).toBe(false);
    expect(userCreateSchema.parse({ name: "A", email: " A@Example.COM ", roleId: ID, passwordMode: "generate" }).email).toBe("a@example.com");
  });
  it("settings keep contact details empty unless provided and validate allowlist hosts", () => {
    const s = {
      brandName: "BV",
      tagline: "",
      logoText: "BV",
      contactEmail: "",
      businessAddress: "",
      social: [],
      analytics: { consentMode: "opt-in", historyRetentionDays: 30 },
      embedAllowlist: ["games.example.com", "*.itch.zone"],
      ads: { enabled: false },
      leaderboards: { enabled: true },
      reviews: { requireModeration: false },
    };
    const parsed = settingsSchema.parse(s);
    expect(parsed.contactEmail).toBeNull();
    expect(parsed.businessAddress).toBeNull();
    expect(settingsSchema.safeParse({ ...s, embedAllowlist: ["https://evil.com/path"] }).success).toBe(false);
    expect(settingsSchema.safeParse({ ...s, social: [{ label: "X", href: "javascript:alert(1)" }] }).success).toBe(false);
  });
  it("SEO template must contain %s", () => {
    expect(seoDefaultsSchema.safeParse({ titleTemplate: "BlizzardVerse", description: "d" }).success).toBe(false);
  });
  it("adsense ids are validated and skip seconds bounded", () => {
    const base = { name: "Top", enabled: true, provider: "adsense", skipAfterSeconds: 5 };
    expect(adPlacementInputSchema.safeParse({ ...base, adsense: { client: "ca-pub-1234567890123456", slot: "1234567", format: "auto" } }).success).toBe(true);
    expect(adPlacementInputSchema.safeParse({ ...base, adsense: { client: "<script>", slot: "1", format: "auto" } }).success).toBe(false);
    expect(adPlacementInputSchema.safeParse({ ...base, skipAfterSeconds: 99, adsense: { client: "ca-pub-1234567890123456", slot: "1234567", format: "auto" } }).success).toBe(false);
  });
  it("audit query drops unsafe filter values", () => {
    expect(auditQuerySchema.parse({ action: "game.*)", targetType: "game" })).toMatchObject({ action: undefined, targetType: "game" });
  });
});
