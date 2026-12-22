import { describe, it, expect } from "vitest";
import {
  REPLAY_2048_MAX_MOVES,
  applyMove,
  canMove,
  initialBoard,
  mulberry32,
  replay2048,
  slideLine,
  spawnTile,
  type Move2048,
} from "./replay-2048";

/** Plays a deterministic game (first valid move in a fixed preference order). */
function autoplay(seed: number, order: readonly Move2048[], limit = 100000): { moves: string; score: number; maxTile: number } {
  const init = initialBoard(seed);
  let board = init.board;
  let moves = "";
  let score = 0;
  while (canMove(board) && moves.length < limit) {
    for (const d of order) {
      const m = applyMove(board, d);
      if (m.changed) {
        board = m.board;
        score += m.gained;
        spawnTile(board, init.rng);
        moves += d;
        break;
      }
    }
  }
  return { moves, score, maxTile: Math.max(...board) };
}

describe("mulberry32", () => {
  it("matches the reference sequence", () => {
    const r = mulberry32(1);
    expect(r()).toBe(0.6270739405881613);
    expect(r()).toBe(0.002735721180215478);
    expect(r()).toBe(0.5274470399599522);
  });
  it("is deterministic per seed and differs across seeds", () => {
    const a = mulberry32(99);
    const b = mulberry32(99);
    const c = mulberry32(100);
    const sa = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(sa);
    expect([c(), c(), c()]).not.toEqual(sa);
  });
});

describe("merge rules", () => {
  it("[2,2,2,2] left -> [4,4,0,0] scoring 8", () => {
    expect(slideLine([2, 2, 2, 2])).toEqual({ line: [4, 4, 0, 0], gained: 8 });
  });
  it("each tile merges at most once per move", () => {
    expect(slideLine([4, 4, 8, 0])).toEqual({ line: [8, 8, 0, 0], gained: 8 });
    expect(slideLine([2, 2, 4, 4])).toEqual({ line: [4, 8, 0, 0], gained: 12 });
    expect(slideLine([8, 4, 4, 0])).toEqual({ line: [8, 8, 0, 0], gained: 8 });
  });
  it("slides across gaps and merges toward the move direction", () => {
    expect(slideLine([2, 0, 2, 2])).toEqual({ line: [4, 2, 0, 0], gained: 4 });
    expect(slideLine([0, 0, 0, 2])).toEqual({ line: [2, 0, 0, 0], gained: 0 });
    expect(slideLine([2, 4, 8, 16])).toEqual({ line: [2, 4, 8, 16], gained: 0 });
  });
  it("applies direction correctly on a full board", () => {
    const board = [
      2, 2, 2, 0,
      0, 0, 0, 0,
      0, 0, 0, 0,
      0, 0, 0, 0,
    ];
    const right = applyMove(board, "R");
    expect(right.board.slice(0, 4)).toEqual([0, 0, 2, 4]);
    expect(right.gained).toBe(4);
    expect(right.changed).toBe(true);

    const col = [
      2, 0, 0, 0,
      2, 0, 0, 0,
      4, 0, 0, 0,
      4, 0, 0, 0,
    ];
    const down = applyMove(col, "D");
    expect([down.board[0], down.board[4], down.board[8], down.board[12]]).toEqual([0, 0, 4, 8]);
    expect(down.gained).toBe(12);
    const up = applyMove(col, "U");
    expect([up.board[0], up.board[4], up.board[8], up.board[12]]).toEqual([4, 8, 0, 0]);
  });
  it("reports unchanged moves", () => {
    const board = [2, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    expect(applyMove(board, "L").changed).toBe(false);
    expect(applyMove(board, "U").changed).toBe(false);
    expect(applyMove(board, "R").changed).toBe(true);
  });
  it("detects a locked board", () => {
    const locked = [2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2];
    expect(canMove(locked)).toBe(false);
    const mergeable = locked.slice();
    mergeable[1] = 2;
    expect(canMove(mergeable)).toBe(true);
  });
});

describe("replay2048", () => {
  it("spawns two tiles deterministically for a new game", () => {
    const { board } = initialBoard(12345);
    expect(board).toEqual([0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 2]);
    expect(replay2048(12345, "")).toEqual({ ok: true, score: 0, maxTile: 2, over: false });
  });

  it("reproduces a full game (golden)", () => {
    const game = autoplay(42, ["L", "D", "R", "U"]);
    expect(game.moves.length).toBe(187);
    expect(game.score).toBe(1808);
    const res = replay2048(42, game.moves);
    expect(res).toEqual({ ok: true, score: 1808, maxTile: 128, over: true });
  });

  it("is deterministic across runs and seeds", () => {
    for (const seed of [0, 1, 7, 0xffffffff, 2024]) {
      const game = autoplay(seed, ["U", "L", "R", "D"]);
      const a = replay2048(seed, game.moves);
      const b = replay2048(seed, game.moves);
      expect(a).toEqual(b);
      expect(a.ok).toBe(true);
      expect(a.over).toBe(true);
      expect(a.score).toBe(game.score);
      expect(a.maxTile).toBe(game.maxTile);
    }
  });

  it("rejects invalid characters", () => {
    expect(replay2048(1, "ULX").ok).toBe(false);
    expect(replay2048(1, "ul").error).toMatch(/invalid move character/);
    expect(replay2048(1, "U L").ok).toBe(false);
  });

  it("rejects moves that do not change the board", () => {
    const game = autoplay(42, ["L", "D", "R", "U"]);
    // After the full game the board is locked: any further move is a no-op.
    const res = replay2048(42, game.moves + "L");
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/does not change the board/);
    // Seed 12345 starts with tiles in the right column: "R" changes nothing.
    expect(replay2048(12345, "R").ok).toBe(false);
  });

  it("rejects oversized and malformed input", () => {
    expect(replay2048(1, "L".repeat(REPLAY_2048_MAX_MOVES + 1)).error).toBe("too many moves");
    expect(replay2048(-1, "").ok).toBe(false);
    expect(replay2048(1.5, "").ok).toBe(false);
    expect(replay2048(2 ** 32, "").ok).toBe(false);
  });
});
