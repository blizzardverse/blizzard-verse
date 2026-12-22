/**
 * Deterministic replay for Frost 2048 ("2048-v1").
 *
 * The rules here must stay identical to games/frost-2048/game.js:
 * - RNG: mulberry32(seed), seed is a uint32.
 * - Spawn: empty cells collected in row-major order (index r*4+c), pick
 *   empties[floor(rng()*empties.length)], value = rng() < 0.9 ? 2 : 4.
 *   A new game spawns twice.
 * - Moves are "U" | "D" | "L" | "R". Standard merge: each tile merges at most
 *   once per move, merges resolve toward the move direction, and the merged
 *   value is added to the score. A move that changes nothing is invalid
 *   (the game never records one). Every valid move spawns exactly one tile.
 * - The game is over when no move changes the board.
 */

export const REPLAY_2048_MAX_MOVES = 20000;
export const BOARD_SIZE = 4;

export type Move2048 = "U" | "D" | "L" | "R";

export interface Replay2048Result {
  ok: boolean;
  score: number;
  maxTile: number;
  over: boolean;
  error?: string;
}

export interface MoveOutcome {
  board: number[];
  gained: number;
  changed: boolean;
}

export function mulberry32(seed: number): () => number {
  let a = seed;
  return function next(): number {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cell(board: readonly number[], index: number): number {
  return board[index] ?? 0;
}

/** Cell indices of line k, ordered starting at the edge the tiles move toward. */
export function lineIndices(dir: Move2048, k: number): number[] {
  const out: number[] = [];
  for (let j = 0; j < BOARD_SIZE; j++) {
    let r: number;
    let c: number;
    if (dir === "L") {
      r = k;
      c = j;
    } else if (dir === "R") {
      r = k;
      c = BOARD_SIZE - 1 - j;
    } else if (dir === "U") {
      r = j;
      c = k;
    } else {
      r = BOARD_SIZE - 1 - j;
      c = k;
    }
    out.push(r * BOARD_SIZE + c);
  }
  return out;
}

/** Slides and merges one line toward index 0. */
export function slideLine(line: readonly number[]): { line: number[]; gained: number } {
  const tiles = line.filter((v) => v !== 0);
  const out: number[] = [];
  let gained = 0;
  for (let i = 0; i < tiles.length; i++) {
    const v = tiles[i] ?? 0;
    if (i + 1 < tiles.length && tiles[i + 1] === v) {
      out.push(v * 2);
      gained += v * 2;
      i++;
    } else {
      out.push(v);
    }
  }
  while (out.length < line.length) out.push(0);
  return { line: out, gained };
}

export function applyMove(board: readonly number[], dir: Move2048): MoveOutcome {
  const next = board.slice();
  let gained = 0;
  let changed = false;
  for (let k = 0; k < BOARD_SIZE; k++) {
    const idx = lineIndices(dir, k);
    const res = slideLine(idx.map((i) => cell(board, i)));
    gained += res.gained;
    idx.forEach((boardIndex, j) => {
      const v = res.line[j] ?? 0;
      if (v !== cell(board, boardIndex)) changed = true;
      next[boardIndex] = v;
    });
  }
  return { board: next, gained, changed };
}

export function spawnTile(board: number[], rng: () => number): void {
  const empties: number[] = [];
  for (let i = 0; i < board.length; i++) if (cell(board, i) === 0) empties.push(i);
  if (empties.length === 0) return;
  const idx = empties[Math.floor(rng() * empties.length)];
  const value = rng() < 0.9 ? 2 : 4;
  if (idx !== undefined) board[idx] = value;
}

export function canMove(board: readonly number[]): boolean {
  for (let i = 0; i < BOARD_SIZE * BOARD_SIZE; i++) {
    const v = cell(board, i);
    if (v === 0) return true;
    const r = Math.floor(i / BOARD_SIZE);
    const c = i % BOARD_SIZE;
    if (c < BOARD_SIZE - 1 && cell(board, i + 1) === v) return true;
    if (r < BOARD_SIZE - 1 && cell(board, i + BOARD_SIZE) === v) return true;
  }
  return false;
}

export function initialBoard(seed: number): { board: number[]; rng: () => number } {
  const rng = mulberry32(seed >>> 0);
  const board = new Array<number>(BOARD_SIZE * BOARD_SIZE).fill(0);
  spawnTile(board, rng);
  spawnTile(board, rng);
  return { board, rng };
}

function isMove(ch: string): ch is Move2048 {
  return ch === "U" || ch === "D" || ch === "L" || ch === "R";
}

export function replay2048(seed: number, moves: string): Replay2048Result {
  const fail = (error: string, score = 0, maxTile = 0): Replay2048Result => ({
    ok: false,
    score,
    maxTile,
    over: false,
    error,
  });
  if (typeof seed !== "number" || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    return fail("invalid seed");
  }
  if (typeof moves !== "string") return fail("moves must be a string");
  if (moves.length > REPLAY_2048_MAX_MOVES) return fail("too many moves");
  if (!/^[UDLR]*$/.test(moves)) return fail("invalid move character");

  const { board: start, rng } = initialBoard(seed);
  let board = start;
  let score = 0;
  for (let i = 0; i < moves.length; i++) {
    const ch = moves.charAt(i);
    if (!isMove(ch)) return fail(`invalid move at ${i}`, score, Math.max(...board));
    const res = applyMove(board, ch);
    if (!res.changed) return fail(`move ${i} (${ch}) does not change the board`, score, Math.max(...board));
    board = res.board;
    score += res.gained;
    spawnTile(board, rng);
  }
  return { ok: true, score, maxTile: Math.max(...board), over: !canMove(board) };
}
