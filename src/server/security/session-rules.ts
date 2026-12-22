/**
 * Pure session lifecycle rules (no I/O) shared by session.ts and unit tests.
 *
 *  - idle timeout IDLE_MS, absolute lifetime ABSOLUTE_MS
 *  - the cookie token rotates every ROTATE_MS (in route handlers); the
 *    previous token stays valid for ROTATION_GRACE_MS so in-flight requests
 *    don't fail. Presenting the previous token after the grace window means
 *    the old token was captured and replayed → anomaly, session revoked.
 */
export const IDLE_MS = 30 * 60 * 1000;
export const ABSOLUTE_MS = 8 * 60 * 60 * 1000;
export const ROTATE_MS = 10 * 60 * 1000;
export const ROTATION_GRACE_MS = 60 * 1000;
/** Step-up re-authentication counts as "recent" for this long. */
export const REAUTH_MAX_AGE_MS = 5 * 60 * 1000;
/** Failed second-factor attempts allowed per pending session. */
export const MAX_MFA_ATTEMPTS = 5;

export interface SessionTimes {
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  rotatedAt?: Date | null;
}

export interface RotationState {
  tokenHash: string;
  previousTokenHash?: string | null;
  previousTokenValidUntil?: Date | null;
}

export type TokenMatch = "current" | "previous_in_grace" | "previous_replayed" | "none";

/** Which of the session's token hashes the presented token matches. */
export function classifyToken(session: RotationState, presentedHash: string, now: number): TokenMatch {
  if (session.tokenHash === presentedHash) return "current";
  if (session.previousTokenHash && session.previousTokenHash === presentedHash) {
    const until = session.previousTokenValidUntil?.getTime() ?? 0;
    return now <= until ? "previous_in_grace" : "previous_replayed";
  }
  return "none";
}

export function isExpired(s: SessionTimes, now: number): boolean {
  return s.expiresAt.getTime() <= now || s.createdAt.getTime() + ABSOLUTE_MS <= now || now - s.lastSeenAt.getTime() > IDLE_MS;
}

/** Sliding idle expiry, capped by the absolute lifetime. */
export function nextExpiry(createdAt: Date, now: number): Date {
  return new Date(Math.min(now + IDLE_MS, createdAt.getTime() + ABSOLUTE_MS));
}

export function needsRotation(s: { createdAt: Date; rotatedAt?: Date | null }, now: number): boolean {
  const last = (s.rotatedAt ?? s.createdAt).getTime();
  return now - last >= ROTATE_MS;
}

/** CSRF header check that also accepts the pre-rotation token during the grace window. */
export function csrfMatches(
  header: string,
  s: { csrfToken: string; previousCsrfToken?: string | null; previousTokenValidUntil?: Date | null },
  now: number,
  eq: (a: string, b: string) => boolean,
): boolean {
  if (!header) return false;
  if (eq(header, s.csrfToken)) return true;
  const until = s.previousTokenValidUntil?.getTime() ?? 0;
  return Boolean(s.previousCsrfToken) && now <= until && eq(header, s.previousCsrfToken ?? "");
}

/** UA binding: a missing stored hash (legacy session) is accepted; otherwise it must match exactly. */
export function uaMatches(stored: string | null | undefined, presented: string): boolean {
  return !stored || stored === presented;
}

export function reauthIsRecent(reauthAt: Date | null | undefined, now: number, maxAgeMs = REAUTH_MAX_AGE_MS): boolean {
  return !!reauthAt && now - reauthAt.getTime() <= maxAgeMs && reauthAt.getTime() <= now + 5000;
}
