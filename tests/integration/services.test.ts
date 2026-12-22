import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { applyMove, initialBoard, spawnTile, type Move2048 } from "@/lib/games/replay-2048";
import { integrationDescribe } from "../helpers/mongo";

const available = await integrationDescribe();

/** Greedy deterministic 2048 run (for verified replay submissions). */
function play2048(seed: number): { moves: string; score: number } {
  const { board: start, rng } = initialBoard(seed);
  let board = start;
  let moves = "";
  let score = 0;
  for (let i = 0; i < 150; i++) {
    const m = (["D", "L", "R", "U"] as Move2048[]).find((d) => applyMove(board, d).changed);
    if (!m) break;
    const res = applyMove(board, m);
    board = res.board;
    score += res.gained;
    spawnTile(board, rng);
    moves += m;
  }
  return { moves, score };
}

describe.skipIf(!available)("backend services (MongoDB)", async () => {
  const fx = await import("../helpers/fixtures");
  const { cols } = await import("@/server/db/collections");
  const games = await import("@/server/services/games/public");
  const taxonomy = await import("@/server/services/taxonomy/public");
  const homepage = await import("@/server/services/homepage/public");
  const reviews = await import("@/server/services/reviews/submit");
  const reviewsPublic = await import("@/server/services/reviews/public");
  const scores = await import("@/server/services/scores/submit");
  const scoresPublic = await import("@/server/services/scores/public");
  const analytics = await import("@/server/services/analytics/ingest");
  const dashboard = await import("@/server/services/analytics/dashboard");
  const jobs = await import("@/server/services/jobs");
  const packages = await import("@/server/services/packages");
  const achievements = await import("@/server/services/achievements");
  const { buildZip, INDEX_HTML } = await import("../helpers/zip-writer");

  let storageDir = "";
  let puzzle: Awaited<ReturnType<typeof fx.createCategory>>;

  beforeAll(async () => {
    ({ storageDir } = await fx.setupIntegrationDb());
    puzzle = await fx.createCategory("puzzle", "Puzzle");
    const tag = await fx.createTag("snow");
    await fx.createGame({ slug: "alpha-frost", title: "Alpha Frost", searchText: "alpha frost snow puzzle", categoryId: puzzle._id, tagIds: [tag._id], stats: { plays: 50, ratingSum: 0, ratingCount: 0, favorites: 0 }, flags: { featured: true, trending: true, popular: false, editorsPick: true } });
    await fx.createGame({ slug: "beta-blitz", title: "Beta Blitz", searchText: "beta blitz snow puzzle", categoryId: puzzle._id, tagIds: [tag._id], stats: { plays: 10, ratingSum: 0, ratingCount: 0, favorites: 0 }, devices: ["desktop"] });
    await fx.createGame({ slug: "hidden-draft", title: "Hidden Draft", status: "draft", searchText: "hidden draft" });
    await fx.createGame({ slug: "future-game", title: "Future", status: "scheduled", publishAt: new Date(Date.now() + 86400_000), searchText: "future" });
    await fx.createGame({ slug: "due-game", title: "Due", status: "scheduled", publishAt: new Date(Date.now() - 1000), publishedAt: null, searchText: "due" });
    await fx.createGame({ slug: "frost-2048", title: "Frost 2048", scoring: fx.SCORING_2048, searchText: "frost 2048" });
  });
  afterAll(async () => {
    await fx.teardownIntegrationDb(storageDir);
  });

  describe("public reads", () => {
    it("lists only visible games, with search, filters and sorting", async () => {
      const all = await games.listGames({ pageSize: 48 });
      const slugs = all.items.map((g) => g.slug);
      expect(slugs).toContain("alpha-frost");
      expect(slugs).toContain("due-game");
      expect(slugs).not.toContain("hidden-draft");
      expect(slugs).not.toContain("future-game");
      expect(all.items[0]?.slug).toBe("alpha-frost"); // popular

      expect((await games.listGames({ q: "SNOW" })).items.map((g) => g.slug).sort()).toEqual(["alpha-frost", "beta-blitz"]);
      expect((await games.listGames({ q: ".*" })).total).toBe(0); // regex metacharacters are escaped
      expect((await games.listGames({ category: "puzzle", device: "mobile" })).items.map((g) => g.slug)).toEqual(["alpha-frost"]);
      expect((await games.listGames({ filter: "featured" })).items.map((g) => g.slug)).toEqual(["alpha-frost"]);
      expect((await games.listGames({ tag: "snow", sort: "title" })).items.map((g) => g.slug)).toEqual(["alpha-frost", "beta-blitz"]);
      expect((await games.listGames({ category: "nope" })).total).toBe(0);
      const paged = await games.listGames({ pageSize: 2, page: 2 });
      expect(paged.items).toHaveLength(2);
      expect(paged.totalPages).toBeGreaterThanOrEqual(2);
    });

    it("returns detail DTOs with launch URLs and hides drafts", async () => {
      const d = await games.getGameBySlug("alpha-frost");
      expect(d?.launch?.kind).toBe("package");
      expect(d?.launch?.url).toMatch(new RegExp(`^${process.env.GAME_ORIGIN}/[a-f0-9]{24}/index\\.html$`));
      expect(d?.category).toEqual({ slug: "puzzle", name: "Puzzle" });
      expect(d?.tags).toEqual([{ slug: "snow", name: "snow" }]);
      expect(await games.getGameBySlug("hidden-draft")).toBeNull();
      expect(await games.getGameBySlug("$ne")).toBeNull();
    });

    it("related games, by-ids order, suggestions, categories", async () => {
      const alpha = await games.getGameBySlug("alpha-frost");
      const beta = await games.getGameBySlug("beta-blitz");
      expect((await games.getRelatedGames(alpha!.id)).map((g) => g.slug)).toEqual(["beta-blitz"]);
      const hidden = await (await cols.games()).findOne({ slug: "hidden-draft" });
      expect((await games.getGamesByIds([beta!.id, "garbage", hidden!._id.toHexString(), alpha!.id])).map((g) => g.slug)).toEqual(["beta-blitz", "alpha-frost"]);
      const sug = await games.searchSuggestions("puz");
      expect(sug.categories).toEqual([{ slug: "puzzle", name: "Puzzle" }]);
      const cats = await taxonomy.listCategories({ withCounts: true });
      expect(cats.find((c) => c.slug === "puzzle")?.gameCount).toBe(2);
    });

    it("resolves the default homepage and skips empty sections", async () => {
      const sections = await homepage.getResolvedHomepage();
      expect(sections.length).toBeGreaterThan(0);
      expect(sections.find((s) => s.type === "hero")).toBeTruthy();
      expect(sections.some((s) => "games" in s && s.games.length === 0)).toBe(false);
    });

    it("picks a deterministic daily challenge", async () => {
      const a = await games.getDailyChallenge(new Date("2026-03-01T10:00:00Z"));
      const b = await games.getDailyChallenge(new Date("2026-03-01T22:00:00Z"));
      expect(a?.game.slug).toBe(b?.game.slug);
      expect(a?.date).toBe("2026-03-01");
    });
  });

  describe("reviews", () => {
    it("upserts one review per player and keeps rating stats exact", async () => {
      const anon = "anon-r1";
      const ip = "ip-1";
      expect(await reviews.submitReview({ slug: "beta-blitz", anonIdHash: anon, ipHash: ip, body: { rating: 4, website: "" } })).toEqual({ status: "visible" });
      await reviews.submitReview({ slug: "beta-blitz", anonIdHash: anon, ipHash: ip, body: { rating: 2, comment: "ok", website: "" } });
      await reviews.submitReview({ slug: "beta-blitz", anonIdHash: "anon-r2", ipHash: ip, body: { rating: 5, website: "" } });
      let g = await (await cols.games()).findOne({ slug: "beta-blitz" });
      expect(g?.stats).toMatchObject({ ratingSum: 7, ratingCount: 2 });
      expect(await (await cols.reviews()).countDocuments({ gameId: g!._id })).toBe(2);

      // Suspicious edit → pending → no longer counted.
      expect(await reviews.submitReview({ slug: "beta-blitz", anonIdHash: "anon-r2", ipHash: ip, body: { rating: 1, comment: "visit www.spam.biz", website: "" } })).toEqual({ status: "pending" });
      g = await (await cols.games()).findOne({ slug: "beta-blitz" });
      expect(g?.stats).toMatchObject({ ratingSum: 2, ratingCount: 1 });
      expect((await reviewsPublic.listVisibleReviews(g!._id.toHexString())).map((r) => r.rating)).toEqual([2]);
    });

    it("silently drops honeypot submissions", async () => {
      expect(await reviews.submitReview({ slug: "alpha-frost", anonIdHash: "bot", ipHash: "ip", body: { rating: 5, website: "http://spam" } })).toEqual({ status: "pending" });
      expect(await (await cols.reviews()).countDocuments({ anonIdHash: "bot" })).toBe(0);
    });
  });

  describe("scores", () => {
    it("verifies a 2048 replay, enforces single use and ranks", async () => {
      const anon = "anon-s1";
      const s = await scores.createScoreSession("frost-2048", anon);
      const nonce = JSON.parse(Buffer.from(s.token.split(".")[0]!, "base64url").toString()).n as string;
      // Make the session look 2 minutes old so the duration is plausible.
      await (await cols.scoreSessions()).updateOne({ nonce }, { $set: { startedAt: new Date(Date.now() - 120_000) } });
      const g = play2048(4242);
      const res = await scores.submitScore({ slug: "frost-2048", anonIdHash: anon, body: { token: s.token, score: g.score, durationMs: 60_000, replay: { seed: 4242, moves: g.moves }, nickname: "Ice Queen" } });
      expect(res).toMatchObject({ accepted: true, verified: true, status: "accepted", rank: 1 });
      await expect(scores.submitScore({ slug: "frost-2048", anonIdHash: anon, body: { token: s.token, score: g.score, durationMs: 60_000, replay: { seed: 4242, moves: g.moves } } })).rejects.toMatchObject({ code: "conflict" });
      const game = await games.getGameBySlug("frost-2048");
      const board = await scoresPublic.getLeaderboard(game!.id, { verifiedOnly: true });
      expect(board[0]).toMatchObject({ rank: 1, nickname: "Ice Queen", score: g.score, verified: true });
    });

    it("rejects tokens for another player or game, and impossible scores", async () => {
      const s = await scores.createScoreSession("alpha-frost", "anon-s2");
      await expect(scores.submitScore({ slug: "alpha-frost", anonIdHash: "someone-else", body: { token: s.token, score: 1, durationMs: 1000 } })).rejects.toMatchObject({ code: "bad_request" });
      await expect(scores.submitScore({ slug: "beta-blitz", anonIdHash: "anon-s2", body: { token: s.token, score: 1, durationMs: 1000 } })).rejects.toMatchObject({ code: "bad_request" });
      const res = await scores.submitScore({ slug: "alpha-frost", anonIdHash: "anon-s2", body: { token: s.token, score: 999_999, durationMs: 1500 } });
      expect(res).toMatchObject({ accepted: false, status: "rejected" });
      const entry = await (await cols.leaderboard()).findOne({ anonIdHash: "anon-s2" });
      expect(entry?.flags).toContain("score_above_max");
    });
  });

  describe("analytics", () => {
    it("dedupes by eventId, rolls up daily and counts one launch per 30 min", async () => {
      const anon = `anon-a-${randomUUID()}`;
      const e1 = randomUUID();
      const body = { events: [{ eventId: e1, name: "game_launch" as const, gameSlug: "beta-blitz" }, { eventId: randomUUID(), name: "game_launch" as const, gameSlug: "beta-blitz" }] };
      expect(await analytics.ingestEvents(body, anon)).toEqual({ accepted: 2, duplicates: 0, ignored: 0 });
      expect(await analytics.ingestEvents({ events: [{ eventId: e1, name: "game_launch", gameSlug: "beta-blitz" }, { eventId: randomUUID(), name: "game_launch", gameSlug: "hidden-draft" }] }, anon)).toEqual({ accepted: 0, duplicates: 1, ignored: 1 });
      const g = await (await cols.games()).findOne({ slug: "beta-blitz" });
      expect(g?.stats.plays).toBe(11);
      const daily = await (await cols.analyticsDaily()).findOne({ name: "game_launch", gameId: g!._id });
      expect(daily?.count).toBe(2);
      await analytics.ingestEvents({ events: [{ eventId: randomUUID(), name: "game_session_end", gameSlug: "beta-blitz", props: { durationMs: 99 * 3600_000 } }] }, anon);
      const end = await (await cols.analyticsDaily()).findOne({ name: "game_session_end", gameId: g!._id });
      expect(end?.totalDurationMs).toBe(analytics.MAX_SESSION_MS);
      expect(await analytics.ingestEvents({ consent: false, events: [{ eventId: randomUUID(), name: "game_launch" }] }, anon)).toEqual({ accepted: 0, duplicates: 0, ignored: 1 });

      const m = await dashboard.getDashboardMetrics({ from: new Date(Date.now() - 86400_000), to: new Date() });
      expect(m.launches).toBeGreaterThanOrEqual(2);
      expect(m.uniqueVisitors).toBeGreaterThanOrEqual(1);
      expect(m.definitions.uniqueVisitors).toMatch(/anonymous/);
    });

    it("rollup verification repairs missing increments", async () => {
      const g = await (await cols.games()).findOne({ slug: "alpha-frost" });
      await (await cols.analyticsEvents()).insertOne({ _id: new ObjectId(), eventId: randomUUID(), name: "game_impression", anonIdHash: "x", gameId: g!._id, categoryId: g!.categoryId, props: {}, createdAt: new Date() });
      const res = await jobs.rollupAnalytics();
      expect(res.corrected).toBeGreaterThanOrEqual(1);
      expect((await (await cols.analyticsDaily()).findOne({ name: "game_impression", gameId: g!._id }))?.count).toBe(1);
    });
  });

  describe("achievements, jobs and packages", () => {
    it("records manifest achievements once", async () => {
      expect(await achievements.recordAchievement("alpha-frost", "anon-x", "first-win")).toEqual({ unlocked: true });
      expect(await achievements.recordAchievement("alpha-frost", "anon-x", "first-win")).toEqual({ unlocked: false });
      await expect(achievements.recordAchievement("alpha-frost", "anon-x", "made-up")).rejects.toMatchObject({ code: "not_found" });
    });

    it("publishes due scheduled games", async () => {
      expect((await jobs.publishScheduled()).published).toBe(1);
      const due = await (await cols.games()).findOne({ slug: "due-game" });
      expect(due?.status).toBe("published");
      expect(due?.publishedAt).toBeInstanceOf(Date);
      expect((await (await cols.games()).findOne({ slug: "future-game" }))?.status).toBe("scheduled");
    });

    it("stores rejected packages with errors and uploads valid ones", async () => {
      const bad = await packages.processGameZip(buildZip([{ name: "../evil.html", data: "x" }]), { uploadedBy: null, gameId: null });
      expect(bad.status).toBe("rejected");
      expect(bad.errors.length).toBeGreaterThan(0);
      const good = await packages.processGameZip(buildZip([{ name: "index.html", data: INDEX_HTML }]), { uploadedBy: null, gameId: null });
      expect(good.status).toBe("ready");
      expect(await packages.deletePackage(good._id)).toBe(1);
    });
  });
});
