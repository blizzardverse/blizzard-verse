import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, generateTotpSecret, hotp, otpauthUrl, totp, totpStep, verifyTotp } from "@/server/services/auth/totp";

// RFC 6238 Appendix B (SHA-1 seed "12345678901234567890").
const SEED = Buffer.from("12345678901234567890", "ascii");
const SEED_B32 = base32Encode(SEED);

describe("TOTP", () => {
  it("base32 round-trips and matches RFC 4648", () => {
    expect(SEED_B32).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode(SEED_B32).equals(SEED)).toBe(true);
    expect(base32Encode(Buffer.from("foobar"))).toBe("MZXW6YTBOI");
    expect(() => base32Decode("01!")).toThrow();
  });

  it.each([
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
  ])("RFC 6238 vector at T=%i", (t, expected) => {
    expect(hotp(SEED, totpStep(t * 1000), 8)).toBe(expected);
  });

  it("verifies current code within ±1 step and rejects others", () => {
    const now = 1_700_000_000_000;
    const secret = generateTotpSecret();
    const code = totp(secret, now);
    expect(verifyTotp(secret, code, { nowMs: now })).toBe(totpStep(now));
    expect(verifyTotp(secret, totp(secret, now - 30_000), { nowMs: now })).toBe(totpStep(now) - 1);
    expect(verifyTotp(secret, totp(secret, now + 30_000), { nowMs: now })).toBe(totpStep(now) + 1);
    expect(verifyTotp(secret, totp(secret, now - 90_000), { nowMs: now })).toBeNull();
    expect(verifyTotp(secret, "12345", { nowMs: now })).toBeNull();
    expect(verifyTotp(secret, "abcdef", { nowMs: now })).toBeNull();
  });

  it("rejects replay of an already used step", () => {
    const now = 1_700_000_000_000;
    const secret = generateTotpSecret();
    const code = totp(secret, now);
    const step = verifyTotp(secret, code, { nowMs: now });
    expect(step).not.toBeNull();
    expect(verifyTotp(secret, code, { nowMs: now, afterStep: step })).toBeNull();
  });

  it("builds an otpauth URL", () => {
    const url = otpauthUrl("ABC", "a@b.c", "BlizzardVerse");
    expect(url).toMatch(/^otpauth:\/\/totp\/BlizzardVerse%3Aa%40b\.c\?/);
    expect(url).toContain("secret=ABC");
  });
});
