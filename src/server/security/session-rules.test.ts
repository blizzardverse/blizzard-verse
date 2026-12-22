import { describe, expect, it } from "vitest";
import { ABSOLUTE_MS, IDLE_MS, ROTATE_MS, ROTATION_GRACE_MS, classifyToken, csrfMatches, isExpired, needsRotation, nextExpiry, reauthIsRecent, uaMatches } from "./session-rules";

const eq = (a: string, b: string) => a === b;
const T0 = Date.UTC(2026, 0, 1, 12);

describe("token rotation grace", () => {
  const s = { tokenHash: "new", previousTokenHash: "old", previousTokenValidUntil: new Date(T0 + ROTATION_GRACE_MS) };
  it("accepts the current token", () => expect(classifyToken(s, "new", T0)).toBe("current"));
  it("accepts the previous token inside the grace window", () => {
    expect(classifyToken(s, "old", T0)).toBe("previous_in_grace");
    expect(classifyToken(s, "old", T0 + ROTATION_GRACE_MS)).toBe("previous_in_grace");
  });
  it("flags reuse of the previous token after the grace window", () => expect(classifyToken(s, "old", T0 + ROTATION_GRACE_MS + 1)).toBe("previous_replayed"));
  it("rejects unknown tokens", () => {
    expect(classifyToken(s, "other", T0)).toBe("none");
    expect(classifyToken({ tokenHash: "a" }, "b", T0)).toBe("none");
  });
  it("rotates every 10 minutes", () => {
    expect(needsRotation({ createdAt: new Date(T0) }, T0 + ROTATE_MS - 1)).toBe(false);
    expect(needsRotation({ createdAt: new Date(T0) }, T0 + ROTATE_MS)).toBe(true);
    expect(needsRotation({ createdAt: new Date(T0 - 3 * ROTATE_MS), rotatedAt: new Date(T0) }, T0 + 1000)).toBe(false);
  });
  it("accepts the previous CSRF token only during the grace window", () => {
    const c = { csrfToken: "c2", previousCsrfToken: "c1", previousTokenValidUntil: new Date(T0 + ROTATION_GRACE_MS) };
    expect(csrfMatches("c2", c, T0 + 10 * ROTATION_GRACE_MS, eq)).toBe(true);
    expect(csrfMatches("c1", c, T0, eq)).toBe(true);
    expect(csrfMatches("c1", c, T0 + ROTATION_GRACE_MS + 1, eq)).toBe(false);
    expect(csrfMatches("", c, T0, eq)).toBe(false);
    expect(csrfMatches("x", { csrfToken: "c2" }, T0, eq)).toBe(false);
  });
});

describe("expiry", () => {
  const base = { createdAt: new Date(T0), lastSeenAt: new Date(T0), expiresAt: new Date(T0 + IDLE_MS) };
  it("idle timeout is 30 minutes", () => {
    expect(IDLE_MS).toBe(30 * 60 * 1000);
    expect(isExpired(base, T0 + IDLE_MS - 1)).toBe(false);
    expect(isExpired(base, T0 + IDLE_MS)).toBe(true);
  });
  it("absolute lifetime is 8 hours even with activity", () => {
    expect(ABSOLUTE_MS).toBe(8 * 3600 * 1000);
    const active = { createdAt: new Date(T0), lastSeenAt: new Date(T0 + ABSOLUTE_MS - 1000), expiresAt: new Date(T0 + ABSOLUTE_MS + IDLE_MS) };
    expect(isExpired(active, T0 + ABSOLUTE_MS)).toBe(true);
  });
  it("sliding expiry is capped by the absolute lifetime", () => {
    expect(nextExpiry(new Date(T0), T0 + 1000).getTime()).toBe(T0 + 1000 + IDLE_MS);
    expect(nextExpiry(new Date(T0), T0 + ABSOLUTE_MS - 60_000).getTime()).toBe(T0 + ABSOLUTE_MS);
  });
});

describe("binding and re-auth", () => {
  it("UA hash must match when stored", () => {
    expect(uaMatches("h1", "h1")).toBe(true);
    expect(uaMatches("h1", "h2")).toBe(false);
    expect(uaMatches(null, "h2")).toBe(true);
  });
  it("re-auth is recent for 5 minutes", () => {
    expect(reauthIsRecent(new Date(T0), T0 + 60_000)).toBe(true);
    expect(reauthIsRecent(new Date(T0), T0 + 6 * 60_000)).toBe(false);
    expect(reauthIsRecent(null, T0)).toBe(false);
  });
});
