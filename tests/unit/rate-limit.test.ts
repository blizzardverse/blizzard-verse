import { beforeEach, describe, expect, it, vi } from "vitest";

describe("rate limiter (memory driver)", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.RATE_LIMIT_DRIVER = "memory";
    delete (globalThis as { __bvRateDriver?: unknown }).__bvRateDriver;
  });

  it("allows up to the limit then blocks with Retry-After", async () => {
    const { limit, enforce, RULES } = await import("@/server/security/rate-limit");
    const max = RULES["auth.login.account"].limit;
    for (let i = 0; i < max; i++) expect((await limit("auth.login.account", "id-a")).ok).toBe(true);
    const blocked = await limit("auth.login.account", "id-a");
    expect(blocked.ok).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
    await expect(enforce("auth.login.account", "id-a")).rejects.toMatchObject({ code: "rate_limited", status: 429 });
  });

  it("keeps identities and rules independent and supports reset", async () => {
    const { limit, resetLimit, RULES } = await import("@/server/security/rate-limit");
    const max = RULES["public.report"].limit;
    for (let i = 0; i <= max; i++) await limit("public.report", "id-b");
    expect((await limit("public.report", "id-b")).ok).toBe(false);
    expect((await limit("public.report", "id-c")).ok).toBe(true);
    expect((await limit("public.rating", "id-b")).ok).toBe(true);
    await resetLimit("public.report", "id-b");
    expect((await limit("public.report", "id-b")).ok).toBe(true);
  });

  it("expires the window", async () => {
    vi.useFakeTimers();
    try {
      const { limit, RULES } = await import("@/server/security/rate-limit");
      const { limit: max, windowSec } = RULES["public.report"];
      for (let i = 0; i <= max; i++) await limit("public.report", "id-d");
      expect((await limit("public.report", "id-d")).ok).toBe(false);
      vi.advanceTimersByTime(windowSec * 1000 + 1);
      expect((await limit("public.report", "id-d")).ok).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
