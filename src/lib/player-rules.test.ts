import { describe, expect, it } from "vitest";
import { codeFrom, nameKey, nameProblem, passProblem, tidyCode, tidyName } from "./player-rules";

describe("player names", () => {
  it("accepts names from anywhere", () => {
    for (const n of ["Ravi", "Ravi K", "फेनिल", "José_9", "a.b-c", "玩家一号"]) expect(nameProblem(n), n).toBeNull();
  });
  it("says what is wrong", () => {
    expect(nameProblem("ab")).toMatch(/at least 3/);
    expect(nameProblem("...")).toMatch(/at least 3/);
    expect(nameProblem("x".repeat(21))).toMatch(/at most 20/);
    expect(nameProblem("ravi@example.com")).toMatch(/not an email/);
    expect(nameProblem("<b>ravi</b>")).toMatch(/Use letters/);
    expect(nameProblem("Ravi\u202eK")).toMatch(/Use letters/);
    for (const n of ["Admin", "a d m i n", "Blizzard-Verse", "support"]) expect(nameProblem(n), n).toMatch(/reserved/);
  });
  it("treats every way of writing a name as the same player", () => {
    expect(new Set(["Ravi K", "ravi-k", "RAVI.K", " ravi_k ", "Ｒavi K"].map((n) => nameKey(tidyName(n)))).size).toBe(1);
  });
});

describe("player passwords", () => {
  it("wants eight characters that are not a pattern or the name", () => {
    expect(passProblem("short")).toMatch(/at least 8/);
    expect(passProblem("abcabcabc")).toMatch(/repeats/);
    expect(passProblem("aaaaaaaaaa")).toMatch(/repeats/);
    expect(passProblem("Ravi.Kumar-99", "ravi kumar")).toMatch(/name/);
    expect(passProblem("sunny six over cover", "ravi")).toBeNull();
  });
});

describe("recovery codes", () => {
  it("makes twenty easy characters in four groups", () => {
    const bytes = new Uint8Array(64).map((_, i) => (i * 37 + 11) % 256);
    expect(codeFrom(bytes)).toMatch(/^(?:[A-HJKMNP-TV-Z2-9]{5}-){3}[A-HJKMNP-TV-Z2-9]{5}$/);
  });
  it("asks for more bytes instead of making a short code", () => {
    expect(codeFrom(new Uint8Array(64).fill(255))).toBe("");
  });
  it("reads a code however it was typed", () => {
    expect(tidyCode(" k7qm2 9xtra–PVB4C-83jne ")).toBe("K7QM29XTRAPVB4C83JNE");
  });
});
