import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch, ApiClientError, rateLimitMessage } from "./api";

afterEach(() => vi.unstubAllGlobals());

describe("apiFetch", () => {
  it("returns parsed JSON", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: 1 }), { status: 200 })));
    await expect(apiFetch<{ ok: number }>("/x")).resolves.toEqual({ ok: 1 });
  });

  it("maps API error bodies and Retry-After", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: { code: "rate_limited", message: "Slow down" } }), { status: 429, headers: { "retry-after": "30" } })),
    );
    const err = await apiFetch("/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    const e = err as ApiClientError;
    expect(e.isRateLimited).toBe(true);
    expect(e.retryAfterSeconds).toBe(30);
    expect(rateLimitMessage(e)).toContain("30 seconds");
  });

  it("maps validation fields", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: { code: "validation_failed", message: "Bad", fields: { rating: "Required" } } }), { status: 422 })),
    );
    const e = (await apiFetch("/x").catch((x: unknown) => x)) as ApiClientError;
    expect(e.fields.rating).toBe("Required");
  });

  it("reports network failures with status 0", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    const e = (await apiFetch("/x").catch((x: unknown) => x)) as ApiClientError;
    expect(e.isNetwork).toBe(true);
  });
});
