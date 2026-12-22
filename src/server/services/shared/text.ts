/**
 * Pure text helpers for user-generated content (no server-only import so they
 * can be unit tested directly). Nothing here renders HTML: UGC is stored and
 * returned as plain text and React escapes it on output.
 */

export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
}

/** Normalize to NFKC, drop control/format chars (keeps \n), collapse whitespace runs, trim, cap length. */
export function plainText(input: string, max: number, opts: { multiline?: boolean } = {}): string {
  let s = input.normalize("NFKC");
  s = s.replace(/\r\n?/g, "\n");
  // Control chars except newline, plus bidi overrides / zero-width chars.
  s = s.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "");
  if (!opts.multiline) s = s.replace(/\n/g, " ");
  s = s.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  return Array.from(s).slice(0, max).join("").trim();
}

/* ------------------------------ profanity ------------------------------ */

// Deliberately small, high-precision list (whole-word match after leetspeak
// folding). Moderators handle the long tail.
const PROFANITY = [
  "fuck", "fucker", "fucking", "motherfucker", "shit", "bullshit", "cunt", "bitch", "bastard", "asshole",
  "dick", "dickhead", "shithead", "cock", "pussy", "whore", "slut", "wanker", "twat", "prick", "retard",
  "nigger", "nigga", "faggot", "fag", "kike", "spic", "chink", "tranny", "rape", "rapist", "nazi",
];
// Matched even inside other words (unambiguous).
const PROFANITY_SUBSTR = ["fuck", "nigger", "nigga", "faggot", "motherf"];

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", $: "s", "!": "i", "|": "i" };

function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[0134578@$!|]/g, (c) => LEET[c] ?? c)
    .replace(/(.)\1{2,}/g, "$1$1"); // fuuuuck -> fuuck
}

export function containsProfanity(text: string): boolean {
  if (!text) return false;
  const folded = fold(text);
  const squashed = folded.replace(/[^a-z]/g, "");
  const dedup = squashed.replace(/(.)\1+/g, "$1");
  for (const w of PROFANITY_SUBSTR) if (squashed.includes(w) || dedup.includes(w)) return true;
  const words = folded.split(/[^a-z]+/).filter(Boolean);
  for (const word of words) {
    const d = word.replace(/(.)\1+/g, "$1");
    if (PROFANITY.includes(word) || PROFANITY.includes(d)) return true;
  }
  return false;
}

const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]{2,}\s?(?:\.|\[dot\]|\(dot\))\s?(?:com|net|org|io|gg|ru|cn|xyz|top|info|biz|ly|me|co|app|site|online|shop|link|click|tk)\b|discord\.gg|t\.me\/|@[a-z0-9_]{3,}\.)/i;

export function containsLink(text: string): boolean {
  return LINK.test(text);
}

/* ------------------------------- nicknames ------------------------------ */

export const NICKNAME_MAX = 24;
export const DEFAULT_NICKNAME = "Player";

/**
 * Letters, digits, space, underscore and dash only; ≤24 chars. Returns
 * DEFAULT_NICKNAME for empty or profane input.
 */
export function sanitizeNickname(raw: string | null | undefined): string {
  if (!raw) return DEFAULT_NICKNAME;
  let s = raw.normalize("NFKC").replace(/[^\p{L}\p{N} _-]/gu, "");
  s = s.replace(/\s+/g, " ").trim();
  s = Array.from(s).slice(0, NICKNAME_MAX).join("").trim();
  if (!s || containsProfanity(s) || containsLink(s)) return DEFAULT_NICKNAME;
  return s;
}
