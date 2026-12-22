import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Score session token: base64url(JSON payload) + "." + HMAC-SHA256 over a
 * domain-separated string. Pure (secret passed in) so it can be unit tested.
 */
export interface ScoreTokenPayload {
  v: 1;
  /** single-use nonce, also stored in score_sessions */
  n: string;
  /** game id (hex) */
  g: string;
  /** anon id hash */
  a: string;
  /** startedAt (ms epoch) */
  s: number;
  /** expiresAt (ms epoch) */
  e: number;
}

const DOMAIN = "bv-score-session:v1:";

function mac(secret: string, body: string): Buffer {
  return createHmac("sha256", secret).update(DOMAIN + body).digest();
}

export function signScoreToken(payload: ScoreTokenPayload, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${mac(secret, body).toString("base64url")}`;
}

export type VerifyResult = { ok: true; payload: ScoreTokenPayload } | { ok: false; reason: "malformed" | "bad_signature" | "expired" };

export function verifyScoreToken(token: string, secret: string, now: number = Date.now()): VerifyResult {
  if (typeof token !== "string" || token.length > 1024) return { ok: false, reason: "malformed" };
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: "malformed" };
  const [body, sig] = parts;
  const expected = mac(secret, body);
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, reason: "bad_signature" };
  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (!isPayload(data)) return { ok: false, reason: "malformed" };
  if (data.e <= now) return { ok: false, reason: "expired" };
  return { ok: true, payload: data };
}

function isPayload(d: unknown): d is ScoreTokenPayload {
  if (typeof d !== "object" || d === null) return false;
  const o = d as Record<string, unknown>;
  return (
    o.v === 1 &&
    typeof o.n === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(o.n) &&
    typeof o.g === "string" && /^[a-f0-9]{24}$/.test(o.g) &&
    typeof o.a === "string" && o.a.length > 0 && o.a.length <= 64 &&
    typeof o.s === "number" && Number.isFinite(o.s) &&
    typeof o.e === "number" && Number.isFinite(o.e)
  );
}
