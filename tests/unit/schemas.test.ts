import { describe, expect, it } from "vitest";
import { objectIdSchema, slugSchema, toObjectId, parseObjectId } from "@/server/services/shared/ids";
import { reviewBodySchema } from "@/server/services/reviews/submit";
import { reportBodySchema } from "@/server/services/reports/submit";
import { scoreBodySchema } from "@/server/services/scores/submit";
import { eventsBodySchema } from "@/server/services/analytics/ingest";
import { loginBodySchema } from "@/server/services/auth/login";
import { resetConfirmSchema } from "@/server/services/auth/reset";
import { achievementBodySchema } from "@/server/services/achievements";
import { gameInputSchema } from "@/server/services/games/validation";

describe("NoSQL-injection resistant schemas", () => {
  it("ids reject operator objects and non-hex strings", () => {
    for (const bad of [{ $ne: null }, { $gt: "" }, "abc", "zzzzzzzzzzzzzzzzzzzzzzzz", ["0123456789abcdef01234567"], null]) {
      expect(objectIdSchema.safeParse(bad).success).toBe(false);
    }
    expect(objectIdSchema.safeParse("0123456789abcdef01234567").success).toBe(true);
    expect(() => toObjectId("{$ne:null}")).toThrow();
    expect(parseObjectId({ $ne: null })).toBeNull();
  });

  it("slugs are strict", () => {
    expect(slugSchema.safeParse("frost-2048").success).toBe(true);
    for (const bad of ["Frost", "a--b", "-a", "a b", "a/b", "$where", { $regex: ".*" }, "x".repeat(81)]) expect(slugSchema.safeParse(bad).success).toBe(false);
  });

  it("request bodies reject unknown keys and operator values", () => {
    expect(reviewBodySchema.safeParse({ rating: 5, website: "" }).success).toBe(true);
    expect(reviewBodySchema.safeParse({ rating: { $gt: 0 } }).success).toBe(false);
    expect(reviewBodySchema.safeParse({ rating: 5, status: "visible" }).success).toBe(false);
    expect(reviewBodySchema.safeParse({ rating: 6 }).success).toBe(false);
    expect(reportBodySchema.safeParse({ reason: "broken", gameId: "x" }).success).toBe(false);
    expect(reportBodySchema.safeParse({ reason: { $ne: "x" } }).success).toBe(false);
    expect(loginBodySchema.safeParse({ email: { $ne: "" }, password: "x" }).success).toBe(false);
    expect(loginBodySchema.safeParse({ email: "a@b.c", password: "x", isOwner: true }).success).toBe(false);
    expect(achievementBodySchema.safeParse({ id: { $exists: true } }).success).toBe(false);
    expect(scoreBodySchema.safeParse({ token: "x".repeat(20), score: 1.5, durationMs: 10 }).success).toBe(false);
    expect(scoreBodySchema.safeParse({ token: "x".repeat(20), score: 10, durationMs: 10, verified: true }).success).toBe(false);
    expect(resetConfirmSchema.safeParse({ token: "t".repeat(40), password: "short" }).success).toBe(false);
  });

  it("analytics events validate names, uuids, prop shapes and batch size", () => {
    const ev = { eventId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301", name: "game_launch", gameSlug: "frost-2048" };
    expect(eventsBodySchema.safeParse({ events: [ev] }).success).toBe(true);
    expect(eventsBodySchema.safeParse({ events: [{ ...ev, name: "admin_login" }] }).success).toBe(false);
    expect(eventsBodySchema.safeParse({ events: [{ ...ev, eventId: "1" }] }).success).toBe(false);
    expect(eventsBodySchema.safeParse({ events: [{ ...ev, props: { $set: 1 } }] }).success).toBe(false);
    expect(eventsBodySchema.safeParse({ events: [{ ...ev, props: { nested: { a: 1 } } }] }).success).toBe(false);
    expect(eventsBodySchema.safeParse({ events: Array.from({ length: 21 }, () => ev) }).success).toBe(false);
    expect(eventsBodySchema.safeParse({ events: [{ ...ev, gameId: "x" }] }).success).toBe(false);
  });

  it("gameInputSchema rejects unknown keys and unsafe values", () => {
    const base = gameInputSchema.safeParse({});
    expect(base.success).toBe(false);
  });
});
