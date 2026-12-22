import { randomInt } from "node:crypto";

/** MFA recovery codes: 10 single-use codes, 10 symbols each (~50 bits), shown once, stored as argon2id hashes. */
export const RECOVERY_CODE_COUNT = 10;
const ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789"; // no 0/O, 1/I/L, U

export function generateRecoveryCode(): string {
  let out = "";
  for (let i = 0; i < 10; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return `${out.slice(0, 5)}-${out.slice(5)}`;
}

export function generateRecoveryCodes(n = RECOVERY_CODE_COUNT): string[] {
  const set = new Set<string>();
  while (set.size < n) set.add(generateRecoveryCode());
  return [...set];
}

/** Canonical form used for hashing/verification: uppercase, no separators. Returns null if malformed. */
export function normalizeRecoveryCode(input: string): string | null {
  const c = input.toUpperCase().replace(/[\s-]/g, "");
  if (c.length !== 10) return null;
  for (const ch of c) if (!ALPHABET.includes(ch)) return null;
  return c;
}
