import { describe, expect, it, vi } from "vitest";
import { AUTH_CHANNEL, logoutCleanup, parseAuthBroadcast, registerAdminCacheClearer } from "@/lib/security/logout";
import { MemoryToken } from "@/lib/security/memory-token";

describe("logoutCleanup", () => {
  it("clears memory tokens and admin caches and broadcasts to other tabs", async () => {
    const token = new MemoryToken({ label: "csrf" });
    token.set("abc");
    const clearer = vi.fn();
    const unregister = registerAdminCacheClearer(clearer);
    const broken = registerAdminCacheClearer(() => {
      throw new Error("boom");
    });
    const other = new BroadcastChannel(AUTH_CHANNEL);
    const received = new Promise<unknown>((resolve) => other.addEventListener("message", (e) => resolve((e as MessageEvent).data), { once: true }));
    logoutCleanup();
    expect(token.get()).toBeNull();
    expect(clearer).toHaveBeenCalledOnce();
    expect(parseAuthBroadcast(await received)).toMatchObject({ type: "logout" });
    other.close();
    unregister();
    broken();
    token.dispose();
  });

  it("validates broadcast messages strictly", () => {
    expect(parseAuthBroadcast({ type: "logout", at: 1 })).toEqual({ type: "logout", at: 1 });
    expect(parseAuthBroadcast({ type: "logout", at: 1, extra: true })).toBeNull();
    expect(parseAuthBroadcast({ type: "login", at: 1 })).toBeNull();
    expect(parseAuthBroadcast("logout")).toBeNull();
    expect(parseAuthBroadcast(JSON.parse('{"type":"logout","at":1,"__proto__":{}}'))).toBeNull();
  });
});
