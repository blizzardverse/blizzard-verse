/**
 * Host side of the BlizzardVerse game SDK protocol (games/_sdk/bv-sdk.js).
 * Messages: { bv: 1, type, payload }. Everything from the game is untrusted.
 *
 * Inbound (game → host), enforced by `createBridgeGuard`:
 *  1. event.source must be the CURRENT iframe's contentWindow
 *  2. event.origin must equal the expected origin: "null" for sandboxed frames
 *     without allow-same-origin (package games: opaque origin), otherwise
 *     new URL(launch.url).origin (third-party embeds / hosted)
 *  3. at most `maxPerSecond` messages per rolling second (hostile-game DoS);
 *     excess messages are dropped
 *  4. nothing is accepted after dispose() (component unmounted / frame reloaded)
 *  5. payload is validated by parseGameMessage into a narrow typed shape with
 *     size caps (save ≤ 32 KB, stats ≤ 8 KB, replay ≤ 256 KB, strings ≤ 64)
 *     and with __proto__/constructor/prototype keys stripped
 *
 * Outbound (host → game): `targetOriginFor()` — the exact embed origin, or
 * "*" ONLY for opaque-origin sandboxed frames, which can't be addressed by any
 * origin string. Host messages never contain secrets (mute/restart/pause/
 * saved game data that the game itself produced), so "*" leaks nothing even if
 * the frame navigated elsewhere.
 */
import { jsonByteLength, MAX_SAVE_BYTES } from "./storage";
import { stripDangerousKeys } from "@/lib/security/json";
import { parseAdGameMessage } from "@/lib/monetization/sdk-messages";
import type { AdGameMessage, AdHostMessageType } from "@/types/monetization";

export type GameMessage =
  | { type: "ready"; caps: { restart: boolean; mute: boolean; save: boolean } }
  | { type: "score"; score: number }
  | { type: "gameover"; score: number; durationMs: number; stats: Record<string, unknown>; replay: Record<string, unknown> | null }
  | { type: "save"; data: unknown }
  | { type: "achievement"; id: string }
  | { type: "event"; name: string }
  /** The player changed graphics or sound inside the game. */
  | { type: "pref"; quality?: "auto" | "low" | "medium" | "high"; muted?: boolean }
  /** Built-in games: how much has loaded (0 to 1; at 1 it can be played), that it can't go on, and the F key. */
  | { type: "progress"; value: number }
  | { type: "failed"; why: "files" | "start" | "lost" }
  | { type: "fullscreen"; on?: boolean }
  /** "Leave the game" in the pause menu, for phones where the game covers the whole screen. */
  | { type: "leave" }
  // SDK v2 ad requests (strictly validated by parseAdGameMessage).
  | AdGameMessage;

export type HostMessageType = "init" | "mute" | "quality" | "restart" | "pause" | "resume" | "full" | AdHostMessageType;

const MAX_SCORE = 1e12;
const MAX_DURATION = 24 * 3600 * 1000;
const MAX_STATS_BYTES = 8 * 1024;
const MAX_REPLAY_BYTES = 256 * 1024;
const ACHIEVEMENT_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v) as unknown;
  return proto === Object.prototype || proto === null;
}

function toCount(v: unknown, max: number): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > max) return null;
  return Math.floor(v);
}

function boundedObject(v: unknown, maxBytes: number): Record<string, unknown> | null {
  if (!isPlainObject(v)) return null;
  const size = jsonByteLength(v);
  if (size === null || size > maxBytes) return null;
  try {
    const clean = stripDangerousKeys(v, 32);
    return isPlainObject(clean) ? clean : null;
  } catch {
    return null;
  }
}

/** Validate a raw postMessage payload from a game. Returns null if invalid. */
export function parseGameMessage(data: unknown): GameMessage | null {
  if (!isPlainObject(data) || data.bv !== 1 || typeof data.type !== "string") return null;
  const p = data.payload === undefined ? {} : data.payload;
  if (!isPlainObject(p)) return null;

  switch (data.type) {
    case "ad_break_request":
    case "ad_reward_request":
      return parseAdGameMessage(data);
    case "ready":
      return { type: "ready", caps: { restart: p.restart === true, mute: p.mute === true, save: p.save === true } };
    case "score": {
      const score = toCount(p.score, MAX_SCORE);
      return score === null ? null : { type: "score", score };
    }
    case "gameover": {
      const score = toCount(p.score, MAX_SCORE);
      const durationMs = toCount(p.durationMs ?? 0, MAX_DURATION);
      if (score === null || durationMs === null) return null;
      const stats = p.stats === undefined ? {} : boundedObject(p.stats, MAX_STATS_BYTES);
      if (stats === null) return null;
      let replay: Record<string, unknown> | null = null;
      if (p.replay !== undefined && p.replay !== null) {
        replay = boundedObject(p.replay, MAX_REPLAY_BYTES);
        if (replay === null) return null;
      }
      return { type: "gameover", score, durationMs, stats, replay };
    }
    case "save": {
      if (!("data" in p)) return null;
      const size = jsonByteLength(p.data);
      if (size === null || size > MAX_SAVE_BYTES) return null;
      try {
        return { type: "save", data: stripDangerousKeys(p.data, 32) ?? null };
      } catch {
        return null;
      }
    }
    case "achievement":
      return typeof p.id === "string" && ACHIEVEMENT_ID.test(p.id) ? { type: "achievement", id: p.id } : null;
    case "event":
      return typeof p.name === "string" && p.name.length > 0 && p.name.length <= 64 ? { type: "event", name: p.name } : null;
    case "pref": {
      const quality = p.quality === "auto" || p.quality === "low" || p.quality === "medium" || p.quality === "high" ? p.quality : undefined;
      const muted = typeof p.muted === "boolean" ? p.muted : undefined;
      if (quality === undefined && muted === undefined) return null;
      return { type: "pref", ...(quality ? { quality } : {}), ...(muted !== undefined ? { muted } : {}) };
    }
    case "progress":
      return typeof p.value === "number" && p.value >= 0 && p.value <= 1 ? { type: "progress", value: p.value } : null;
    case "failed":
      return p.why === "files" || p.why === "start" || p.why === "lost" ? { type: "failed", why: p.why } : null;
    case "fullscreen":
      return p.on === undefined ? { type: "fullscreen" } : typeof p.on === "boolean" ? { type: "fullscreen", on: p.on } : null;
    case "leave":
      return { type: "leave" };
    default:
      return null;
  }
}

/* ---------------- origin + source + rate guard ---------------- */

export type LaunchKind = "package" | "embed" | "hosted";

/** True when the sandbox string grants allow-same-origin (frame keeps its real origin). */
export function sandboxKeepsOrigin(sandbox: string): boolean {
  return sandbox.split(/\s+/).includes("allow-same-origin");
}

/** Origin the frame's messages must carry: "null" for opaque sandboxed frames, else the URL's origin. */
export function expectedOriginFor(url: string, sandbox: string): string | null {
  if (!sandboxKeepsOrigin(sandbox)) return "null";
  try {
    const o = new URL(url).origin;
    return o === "null" ? null : o;
  } catch {
    return null;
  }
}

/** postMessage targetOrigin: exact origin when known; "*" only for opaque (sandboxed) frames. */
export function targetOriginFor(url: string, sandbox: string): string | null {
  const o = expectedOriginFor(url, sandbox);
  if (o === null) return null; // invalid URL: don't send at all
  return o === "null" ? "*" : o;
}

export interface InboundEvent {
  source: unknown;
  origin: string;
  data: unknown;
}

export interface BridgeGuardOptions {
  /** Returns the current iframe's contentWindow (null when unmounted). */
  getSource: () => unknown;
  expectedOrigin: string | null;
  maxPerSecond?: number;
  /** Max serialized size of any inbound message (before type-specific caps). */
  maxMessageBytes?: number;
}

export interface BridgeGuard {
  accept(e: InboundEvent, now?: number): GameMessage | null;
  dispose(): void;
  readonly dropped: number;
}

export const DEFAULT_MAX_MESSAGES_PER_SECOND = 60;
export const MAX_INBOUND_MESSAGE_BYTES = MAX_REPLAY_BYTES + 16 * 1024;

export function createBridgeGuard(opts: BridgeGuardOptions): BridgeGuard {
  const max = opts.maxPerSecond ?? DEFAULT_MAX_MESSAGES_PER_SECOND;
  const maxBytes = opts.maxMessageBytes ?? MAX_INBOUND_MESSAGE_BYTES;
  let disposed = false;
  let windowStart = 0;
  let count = 0;
  let dropped = 0;
  return {
    accept(e, now = Date.now()) {
      if (disposed || opts.expectedOrigin === null) return null;
      const src = opts.getSource();
      if (!src || e.source !== src) return null;
      if (e.origin !== opts.expectedOrigin) return null;
      if (now - windowStart >= 1000) {
        windowStart = now;
        count = 0;
      }
      if (++count > max) {
        dropped++;
        return null;
      }
      const size = jsonByteLength(e.data);
      if (size === null || size > maxBytes) return null;
      return parseGameMessage(e.data);
    },
    dispose() {
      disposed = true;
    },
    get dropped() {
      return dropped;
    },
  };
}

export function hostMessage(type: HostMessageType, payload: Record<string, unknown> = {}) {
  return { bv: 1 as const, type, payload };
}

/** Parse "16:9" style ratios into a CSS aspect-ratio value; defaults to 16/9. */
export function parseAspectRatio(v: string): { w: number; h: number } {
  const m = /^(\d{1,3}):(\d{1,3})$/.exec(v.trim());
  const w = m ? Number(m[1]) : 16;
  const h = m ? Number(m[2]) : 9;
  return w > 0 && h > 0 ? { w, h } : { w: 16, h: 9 };
}
