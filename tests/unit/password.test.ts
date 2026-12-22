import { describe, expect, it } from "vitest";
import { hashPassword, passwordSchema, verifyPassword } from "@/server/security/password";

describe("password policy", () => {
  it.each(["short1A", "alllowercase123", "ALLUPPERCASE123", "NoDigitsHereAtAll", "aaaaaaaaaaaaaaaa", "x".repeat(300)])("rejects %s", (p) => {
    expect(passwordSchema.safeParse(p).success).toBe(false);
  });
  it("accepts a strong password", () => {
    expect(passwordSchema.safeParse("Glacier-Peak-2048").success).toBe(true);
  });
  it("hashes with argon2id and verifies", async () => {
    const h = await hashPassword("Glacier-Peak-2048");
    expect(h.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(h, "Glacier-Peak-2048")).toBe(true);
    expect(await verifyPassword(h, "glacier-peak-2048")).toBe(false);
    expect(await verifyPassword("not-a-hash", "x")).toBe(false);
  });
});
