/**
 * Admin password policy (pure; no I/O). Applied to password changes, resets
 * and admin-set passwords on top of the base length/character-class rules:
 *  - not a common/breached password (bundled list; also after undoing
 *    leetspeak and stripping leading/trailing digits and symbols)
 *  - doesn't contain the email local part, the person's name or the brand name
 *  - not a repetition of a short unit ("abcabcabcabc")
 * Reuse of recent passwords is checked separately (needs the stored hashes).
 */
import { COMMON_PASSWORDS } from "./common-passwords";

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 256;
export const PASSWORD_HISTORY = 5;
const BRAND_WORDS = ["blizzardverse", "blizzard", "bverse"];

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", $: "s", "!": "i", "+": "t", "|": "l" };

export function deLeet(s: string): string {
  return s.replace(/[0134578@$!+|]/g, (c) => LEET[c] ?? c);
}

/** Lowercased core without leading/trailing digits and symbols ("Michael1987!" → "michael"). */
export function passwordCore(s: string): string {
  return s.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "");
}

export function isCommonPassword(password: string): boolean {
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return true;
  const core = passwordCore(password);
  if (core.length >= 4 && COMMON_PASSWORDS.has(core)) return true;
  const leet = deLeet(lower);
  if (COMMON_PASSWORDS.has(leet)) return true;
  const leetCore = leet.replace(/^[^a-z]+|[^a-z]+$/g, "");
  if (leetCore.length >= 4 && COMMON_PASSWORDS.has(leetCore)) return true;
  // Two concatenated common words with digits ("Password123password") are also weak.
  const unit = /^(.+?)\1+$/.exec(core)?.[1];
  return !!unit && unit.length >= 3 && COMMON_PASSWORDS.has(unit);
}

export interface PasswordContext {
  email?: string | null;
  name?: string | null;
  brandName?: string | null;
}

export function passwordPolicyProblems(password: string, context: PasswordContext = {}): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN) problems.push(`Use at least ${PASSWORD_MIN} characters.`);
  if (password.length > PASSWORD_MAX) problems.push(`Use at most ${PASSWORD_MAX} characters.`);
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) problems.push("Include upper and lower case letters and a number.");
  if (/^(.{1,4})\1+$/.test(password)) problems.push("Password is too repetitive.");
  if (isCommonPassword(password)) problems.push("This password is too common — it appears in lists of breached passwords.");

  const lower = password.toLowerCase();
  const plain = deLeet(lower);
  const compact = lower.replace(/[^a-z0-9]/g, "");
  const plainCompact = deLeet(lower).replace(/[^a-z0-9]/g, "");
  const contains = (needle: string) => lower.includes(needle) || plain.includes(needle) || compact.includes(needle) || plainCompact.includes(needle);
  const local = context.email?.split("@")[0]?.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (local && local.length >= 3 && contains(local)) problems.push("Don't include your email address.");
  const nameParts = (context.name ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((p) => p.length >= 4);
  if (nameParts.some(contains)) problems.push("Don't include your name.");
  const brand = (context.brandName ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const brands = brand.length >= 4 ? [...BRAND_WORDS, brand] : BRAND_WORDS;
  if (brands.some(contains)) problems.push("Don't include the site or brand name.");
  return [...new Set(problems)];
}
