import { describe, expect, it } from "vitest";
import { inspect } from "node:util";
import { clearAllMemoryTokens, MemoryToken } from "@/lib/security/memory-token";

describe("MemoryToken", () => {
  it("expires, supports single-use take, and is never serialized", () => {
    const t = new MemoryToken({ label: "test" });
    t.set("secret-value", 1000, 0);
    expect(t.get(500)).toBe("secret-value");
    expect(JSON.stringify({ t })).toBe('{"t":"[redacted]"}');
    expect(String(t)).toBe("[redacted]");
    expect(inspect(t)).not.toContain("secret-value");
    expect(Object.keys(t)).not.toContain("value");
    expect(JSON.stringify({ ...t })).not.toContain("secret-value");
    expect(structuredClone({ ...t })).not.toHaveProperty("value");
    expect(t.get(1000)).toBeNull();
    t.set("once", 1000, 0);
    expect(t.take(1)).toBe("once");
    expect(t.get(2)).toBeNull();
    t.dispose();
  });

  it("accepts ISO expiry and refuses already-expired values", () => {
    const t = new MemoryToken({ label: "iso" });
    t.set("v", new Date(10_000).toISOString(), 0);
    expect(t.get(9_999)).toBe("v");
    t.set("v", new Date(5).toISOString(), 10);
    expect(t.get(10)).toBeNull();
    t.set("v", "not a date", 0);
    expect(t.get(0)).toBeNull();
    t.dispose();
  });

  it("clearAllMemoryTokens wipes every token", () => {
    const a = new MemoryToken({ label: "a" });
    const b = new MemoryToken({ label: "b" });
    a.set("1");
    b.set("2");
    clearAllMemoryTokens();
    expect(a.get()).toBeNull();
    expect(b.get()).toBeNull();
    a.dispose();
    b.dispose();
  });
});
