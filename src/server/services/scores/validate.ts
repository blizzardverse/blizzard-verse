import type { GameScoringConfig } from "@/server/models/types";
import { replay2048, type Replay2048Result } from "@/lib/games/replay-2048";

/**
 * Pure plausibility checks for a score submission.
 *  - hard failures → the entry is stored as `rejected`
 *  - soft flags    → stored as `flagged` (hidden until a moderator approves)
 *  - verified      → deterministic replay reproduced the exact score
 */
export const CLOCK_SKEW_MS = 5_000;
/** Human input ceiling for replayed move games (moves per second). */
export const MAX_MOVES_PER_SECOND = 25;

export interface ScoreCheckInput {
  score: number;
  durationMs: number;
  /** server-side session start / submission time (ms epoch) */
  startedAt: number;
  now: number;
  scoring: GameScoringConfig;
  replay?: unknown;
}

export interface ScoreCheckResult {
  hard: string[];
  flags: string[];
  verified: boolean;
  status: "accepted" | "flagged" | "rejected";
}

export interface Replay2048Payload {
  seed: number;
  moves: string;
}

export function parseReplay2048(replay: unknown): Replay2048Payload | null {
  if (typeof replay !== "object" || replay === null) return null;
  const r = replay as Record<string, unknown>;
  if (typeof r.seed !== "number" || !Number.isInteger(r.seed) || r.seed < 0 || r.seed > 0xffffffff) return null;
  if (typeof r.moves !== "string" || r.moves.length > 20000 || !/^[UDLR]*$/.test(r.moves)) return null;
  return { seed: r.seed, moves: r.moves };
}

export function checkScore(input: ScoreCheckInput, replayFn: (seed: number, moves: string) => Replay2048Result = replay2048): ScoreCheckResult {
  const hard: string[] = [];
  const flags: string[] = [];
  const { score, durationMs, scoring } = input;
  const elapsed = Math.max(0, input.now - input.startedAt);

  if (!Number.isInteger(score) || score < 0) hard.push("invalid_score");
  if (!Number.isInteger(durationMs) || durationMs < 0) hard.push("invalid_duration");
  if (score > scoring.maxScore) hard.push("score_above_max");
  if (durationMs < scoring.minDurationMs) hard.push("duration_below_min");

  const seconds = Math.max(durationMs, 1) / 1000;
  if (score / seconds > scoring.maxScorePerSecond) flags.push("score_rate_too_high");

  let verified = false;
  if (scoring.replay === "2048-v1") {
    const replay = parseReplay2048(input.replay);
    if (input.replay === undefined || input.replay === null) flags.push("replay_missing");
    else if (!replay) hard.push("replay_malformed");
    else {
      const res = replayFn(replay.seed, replay.moves);
      if (!res.ok) hard.push("replay_invalid");
      else if (res.score !== score) hard.push("replay_score_mismatch");
      else {
        verified = true;
        if (replay.moves.length / seconds > MAX_MOVES_PER_SECOND) flags.push("move_rate_too_high");
      }
    }
  }

  // The game can't have run longer than the server-side session (allowing
  // clock skew). A replay-verified game may legitimately include time from a
  // resumed save, so it's only flagged instead of rejected.
  if (durationMs > elapsed + CLOCK_SKEW_MS) {
    if (verified) flags.push("duration_exceeds_session");
    else hard.push("duration_exceeds_session");
  }

  const status = hard.length > 0 ? "rejected" : flags.length > 0 ? "flagged" : "accepted";
  return { hard, flags, verified: verified && hard.length === 0, status };
}
