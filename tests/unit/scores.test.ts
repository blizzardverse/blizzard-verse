import { describe, expect, it } from "vitest";
import { applyMove, initialBoard, spawnTile, type Move2048 } from "@/lib/games/replay-2048";
import { signScoreToken, verifyScoreToken, type ScoreTokenPayload } from "@/server/services/scores/token";
import { checkScore, parseReplay2048 } from "@/server/services/scores/validate";
import type { GameScoringConfig } from "@/server/models/types";

const SECRET = "x".repeat(40);
const payload = (over: Partial<ScoreTokenPayload> = {}): ScoreTokenPayload => ({
  v: 1,
  n: "abcdefghijklmnopqrstuvwx",
  g: "0123456789abcdef01234567",
  a: "anonhash",
  s: 1_000,
  e: 10_000,
  ...over,
});

describe("score session tokens", () => {
  it("round-trips", () => {
    const t = signScoreToken(payload(), SECRET);
    expect(verifyScoreToken(t, SECRET, 5_000)).toEqual({ ok: true, payload: payload() });
  });
  it("rejects tampering, wrong secret, expiry and garbage", () => {
    const t = signScoreToken(payload(), SECRET);
    const [body, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify(payload({ a: "someone-else" }))).toString("base64url");
    expect(verifyScoreToken(`${forged}.${sig}`, SECRET, 5_000)).toEqual({ ok: false, reason: "bad_signature" });
    expect(verifyScoreToken(t, "y".repeat(40), 5_000)).toEqual({ ok: false, reason: "bad_signature" });
    expect(verifyScoreToken(t, SECRET, 10_000)).toEqual({ ok: false, reason: "expired" });
    expect(verifyScoreToken(`${body}`, SECRET, 5_000).ok).toBe(false);
    expect(verifyScoreToken("a.b.c", SECRET, 5_000).ok).toBe(false);
    const badShape = Buffer.from(JSON.stringify({ v: 2 })).toString("base64url");
    const signed = signScoreToken(payload(), SECRET).split(".")[1];
    expect(verifyScoreToken(`${badShape}.${signed}`, SECRET).ok).toBe(false);
  });
});

/** Plays a deterministic greedy game and returns the replay + exact score. */
function playGame(seed: number, maxMoves = 300): { moves: string; score: number } {
  const { board: start, rng } = initialBoard(seed);
  let board = start;
  let moves = "";
  let score = 0;
  const order: Move2048[] = ["D", "L", "R", "U"];
  for (let i = 0; i < maxMoves; i++) {
    let moved = false;
    for (const m of order) {
      const res = applyMove(board, m);
      if (res.changed) {
        board = res.board;
        score += res.gained;
        spawnTile(board, rng);
        moves += m;
        moved = true;
        break;
      }
    }
    if (!moved) break;
  }
  return { moves, score };
}

const scoring2048: GameScoringConfig = { enabled: true, maxScore: 4_000_000, maxScorePerSecond: 6000, minDurationMs: 1000, lowerIsBetter: false, replay: "2048-v1" };
const scoringPlain: GameScoringConfig = { enabled: true, maxScore: 10_000, maxScorePerSecond: 100, minDurationMs: 2000, lowerIsBetter: false, replay: "none" };

describe("checkScore", () => {
  const now = 1_000_000;
  const startedAt = now - 120_000;

  it("verifies an exact 2048 replay", () => {
    const g = playGame(12345);
    expect(g.score).toBeGreaterThan(0);
    const r = checkScore({ score: g.score, durationMs: 60_000, startedAt, now, scoring: scoring2048, replay: { seed: 12345, moves: g.moves } });
    expect(r).toMatchObject({ status: "accepted", verified: true, hard: [], flags: [] });
  });

  it("rejects a replay whose score doesn't match", () => {
    const g = playGame(7);
    const r = checkScore({ score: g.score + 4, durationMs: 60_000, startedAt, now, scoring: scoring2048, replay: { seed: 7, moves: g.moves } });
    expect(r.status).toBe("rejected");
    expect(r.hard).toContain("replay_score_mismatch");
  });

  it("rejects an illegal replay and malformed replays", () => {
    expect(checkScore({ score: 0, durationMs: 60_000, startedAt, now, scoring: scoring2048, replay: { seed: 1, moves: "UUUUUUUUUUUUUUUUUUUU" } }).hard).toContain("replay_invalid");
    expect(checkScore({ score: 0, durationMs: 60_000, startedAt, now, scoring: scoring2048, replay: { seed: -1, moves: "U" } }).hard).toContain("replay_malformed");
    expect(parseReplay2048({ seed: 1, moves: "UXD" })).toBeNull();
  });

  it("flags a missing replay instead of verifying", () => {
    const r = checkScore({ score: 100, durationMs: 60_000, startedAt, now, scoring: scoring2048 });
    expect(r).toMatchObject({ status: "flagged", verified: false });
    expect(r.flags).toContain("replay_missing");
  });

  it("rejects scores above maxScore and runs shorter than minDurationMs", () => {
    expect(checkScore({ score: 10_001, durationMs: 200_000, startedAt: now - 300_000, now, scoring: scoringPlain }).hard).toContain("score_above_max");
    expect(checkScore({ score: 10, durationMs: 500, startedAt, now, scoring: scoringPlain }).hard).toContain("duration_below_min");
  });

  it("rejects a duration longer than the server-side session (+skew)", () => {
    const r = checkScore({ score: 10, durationMs: 200_000, startedAt, now, scoring: scoringPlain });
    expect(r.hard).toContain("duration_exceeds_session");
    expect(checkScore({ score: 10, durationMs: 124_000, startedAt, now, scoring: scoringPlain }).status).toBe("accepted");
  });

  it("only flags (not rejects) a verified replay that includes resumed time", () => {
    const g = playGame(99);
    const r = checkScore({ score: g.score, durationMs: 600_000, startedAt, now, scoring: scoring2048, replay: { seed: 99, moves: g.moves } });
    expect(r.status).toBe("flagged");
    expect(r.flags).toContain("duration_exceeds_session");
  });

  it("flags implausible score rates", () => {
    const r = checkScore({ score: 9_000, durationMs: 10_000, startedAt, now, scoring: scoringPlain });
    expect(r.status).toBe("flagged");
    expect(r.flags).toContain("score_rate_too_high");
  });

  it("accepts plausible unverified scores", () => {
    expect(checkScore({ score: 500, durationMs: 60_000, startedAt, now, scoring: scoringPlain })).toMatchObject({ status: "accepted", verified: false });
  });
});
