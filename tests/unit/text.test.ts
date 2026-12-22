import { describe, expect, it } from "vitest";
import { containsLink, containsProfanity, DEFAULT_NICKNAME, escapeRegex, plainText, sanitizeNickname } from "@/server/services/shared/text";

describe("nicknames", () => {
  it("keeps letters, digits, space, _ and -", () => {
    expect(sanitizeNickname("Ice_Queen-42")).toBe("Ice_Queen-42");
    expect(sanitizeNickname("  Zoë   Frost  ")).toBe("Zoë Frost");
    expect(sanitizeNickname("<script>alert(1)</script>")).toBe("scriptalert1script");
    expect(sanitizeNickname("a".repeat(40))).toHaveLength(24);
  });
  it("falls back to the default for empty, profane or link nicknames", () => {
    expect(sanitizeNickname("")).toBe(DEFAULT_NICKNAME);
    expect(sanitizeNickname("!!!")).toBe(DEFAULT_NICKNAME);
    expect(sanitizeNickname("fuck you")).toBe(DEFAULT_NICKNAME);
    expect(sanitizeNickname("F_U_C_K")).toBe(DEFAULT_NICKNAME);
    expect(sanitizeNickname(null)).toBe(DEFAULT_NICKNAME);
  });
  it("strips zero-width and bidi characters", () => {
    expect(sanitizeNickname("Fr\u200Bost\u202E")).toBe("Frost");
  });
});

describe("profanity filter", () => {
  it("catches common words, leetspeak and stretching", () => {
    for (const s of ["what the fuck", "sh1t game", "fuuuuuck", "f.u.c.k", "you b1tch", "motherfucker"]) expect(containsProfanity(s), s).toBe(true);
  });
  it("avoids obvious false positives", () => {
    for (const s of ["Scunthorpe classic", "peacock feathers", "grape juice", "great game!", "assassin", "cocktail", "class act"]) expect(containsProfanity(s), s).toBe(false);
  });
});

describe("links", () => {
  it("detects links", () => {
    for (const s of ["visit https://x.y", "www.spam.biz", "go to cheap-coins.com now", "discord.gg/abc", "spam [dot] ru"]) expect(containsLink(s), s).toBe(true);
  });
  it("ignores normal text", () => {
    for (const s of ["great game, 10/10", "level 3.5 is hard", "ok."]) expect(containsLink(s), s).toBe(false);
  });
});

describe("plainText / escapeRegex", () => {
  it("normalizes and bounds text", () => {
    expect(plainText("  a\u0000b\tc  ", 10)).toBe("ab c");
    expect(plainText("line1\r\n\n\n\nline2", 50, { multiline: true })).toBe("line1\n\nline2");
    expect(plainText("line1\nline2", 50)).toBe("line1 line2");
    expect(plainText("😀".repeat(10), 3)).toBe("😀😀😀");
  });
  it("escapes regex metacharacters so search can't inject patterns", () => {
    const re = new RegExp(escapeRegex("a.*(b)|[c]$"));
    expect(re.test("a.*(b)|[c]$")).toBe(true);
    expect(re.test("aXXb")).toBe(false);
  });
});
