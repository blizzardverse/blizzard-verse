/**
 * Validation for the SDK v2 ad messages (games/_sdk/bv-sdk.js). Everything
 * from a game is untrusted: strict shapes, short ids, slug-like names, and
 * reward names must be declared for this game (checked by the caller).
 */
import type { AdGameMessage, AdHostMessageType, BreakOutcome } from "@/types/monetization";

const ID_RE = /^[a-z0-9-]{1,48}$/;
const NAME_RE = /^[a-z0-9-]{1,64}$/;
const REWARD_NAME_RE = /^[a-z0-9-]{1,40}$/;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v) as unknown;
  return proto === Object.prototype || proto === null;
}

/** Parse a raw `{ bv: 1, type, payload }` ad message; null for anything else. */
export function parseAdGameMessage(data: unknown): AdGameMessage | null {
  if (!isPlainObject(data) || data.bv !== 1 || typeof data.type !== "string") return null;
  const p = data.payload;
  if (!isPlainObject(p)) return null;
  const id = p.id;
  if (typeof id !== "string" || !ID_RE.test(id)) return null;
  if (data.type === "ad_break_request") {
    if (p.breakType !== "next") return null; // only genuine level transitions are supported
    if (typeof p.name !== "string" || !NAME_RE.test(p.name)) return null;
    return { type: "ad_break_request", id, breakType: "next", name: p.name };
  }
  if (data.type === "ad_reward_request") {
    if (typeof p.name !== "string" || !REWARD_NAME_RE.test(p.name)) return null;
    const label = typeof p.label === "string" ? p.label.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80) : "";
    return { type: "ad_reward_request", id, name: p.name, label };
  }
  return null;
}

export function isAdMessageType(t: unknown): boolean {
  return t === "ad_break_request" || t === "ad_reward_request";
}

export function adHostMessage(type: AdHostMessageType, payload: { id: string; outcome?: BreakOutcome }) {
  return { bv: 1 as const, type, payload };
}

/** The `ads` capability block sent in `init` (names only; labels come from the server-validated manifest). */
export function initAdsPayload(e: { interstitial: boolean; rewarded: { name: string }[] }): { interstitial: boolean; rewarded: string[] } {
  return { interstitial: e.interstitial, rewarded: e.rewarded.map((r) => r.name) };
}
