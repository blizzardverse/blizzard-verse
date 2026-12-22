import { describe, expect, it } from "vitest";
import { COMMON_PASSWORDS } from "./common-passwords";
import { backoffDelayMs, shouldReportStuffing } from "./attempts-rules";
import { deLeet, isCommonPassword, passwordCore, passwordPolicyProblems } from "./password-policy";
import { generateRecoveryCodes, normalizeRecoveryCode } from "./recovery-codes";

describe("common password list", () => {
  it("bundles at least 1,000 unique lowercase entries", () => {
    expect(COMMON_PASSWORDS.size).toBeGreaterThanOrEqual(1000);
    for (const p of COMMON_PASSWORDS) expect(p).toBe(p.toLowerCase());
  });
  it("detects common passwords, including leetspeak and digit/symbol padding", () => {
    expect(isCommonPassword("password")).toBe(true);
    expect(isCommonPassword("P@ssw0rd")).toBe(true);
    expect(isCommonPassword("Michael1987!!")).toBe(true);
    expect(isCommonPassword("2024Summer2024")).toBe(true);
    expect(isCommonPassword("dragondragondragon")).toBe(true);
    expect(isCommonPassword("Glacier-Fox-Lantern")).toBe(false);
  });
  it("helpers normalize", () => {
    expect(deLeet("p@55w0rd")).toBe("password");
    expect(passwordCore("123Monkey!!")).toBe("monkey");
  });
});

describe("passwordPolicyProblems", () => {
  it("accepts a strong, unique password", () => {
    expect(passwordPolicyProblems("Glacier-Fox-2026x", { email: "sam@example.com", name: "Sam Rivera", brandName: "BlizzardVerse" })).toEqual([]);
  });
  it("rejects common, short, class-poor and repetitive passwords", () => {
    expect(passwordPolicyProblems("Password1234")).toContainEqual(expect.stringMatching(/common/));
    expect(passwordPolicyProblems("Ab1")).toContainEqual(expect.stringMatching(/12/));
    expect(passwordPolicyProblems("alllowercase-words-99")).toContainEqual(expect.stringMatching(/upper/));
    expect(passwordPolicyProblems("Ab1Ab1Ab1Ab1")).toContainEqual(expect.stringMatching(/repetitive/));
  });
  it("rejects passwords containing the email local part, name or brand", () => {
    expect(passwordPolicyProblems("Riverstone-88X", { email: "riverstone@example.com" })).toContainEqual(expect.stringMatching(/email/));
    expect(passwordPolicyProblems("Hello-Rivera-2026", { name: "Sam Rivera" })).toContainEqual(expect.stringMatching(/name/));
    expect(passwordPolicyProblems("Bl1zzardVerse-Admin9")).toContainEqual(expect.stringMatching(/brand/));
    expect(passwordPolicyProblems("Frosty-Arcade-2026x", { brandName: "Frosty Arcade" })).toContainEqual(expect.stringMatching(/brand/));
  });
});

describe("brute-force backoff", () => {
  it("is 2^n × 250 ms capped at 8 s", () => {
    expect(backoffDelayMs(0)).toBe(0);
    expect(backoffDelayMs(1)).toBe(500);
    expect(backoffDelayMs(2)).toBe(1000);
    expect(backoffDelayMs(4)).toBe(4000);
    expect(backoffDelayMs(5)).toBe(8000);
    expect(backoffDelayMs(50)).toBe(8000);
    expect(backoffDelayMs(-3)).toBe(0);
  });
  it("reports credential stuffing at the threshold and each doubling", () => {
    expect(shouldReportStuffing(9)).toBe(false);
    expect(shouldReportStuffing(10)).toBe(true);
    expect(shouldReportStuffing(11)).toBe(false);
    expect(shouldReportStuffing(20)).toBe(true);
    expect(shouldReportStuffing(30)).toBe(false);
    expect(shouldReportStuffing(40)).toBe(true);
  });
});

describe("recovery codes", () => {
  it("generates 10 unique well-formed codes", () => {
    const codes = generateRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) {
      expect(c).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
      expect(normalizeRecoveryCode(c)).toBe(c.replace("-", ""));
    }
  });
  it("normalizes user input and rejects malformed codes", () => {
    expect(normalizeRecoveryCode(" abcde-fghjk ")).toBe("ABCDEFGHJK");
    expect(normalizeRecoveryCode("ABCDE-FGHJ")).toBeNull();
    expect(normalizeRecoveryCode("ABCDE-FGHI0")).toBeNull();
  });
});
