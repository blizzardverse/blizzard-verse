/** Rules for player accounts, shared by the form and the server. Pure. */
export const NAME_MIN = 3;
export const NAME_MAX = 20;
export const PASS_MIN = 8;
export const PASS_MAX = 200;

const NAME = /^[\p{L}\p{N}](?:[\p{L}\p{M}\p{N} ._-]*[\p{L}\p{M}\p{N}])?$/u;
/** Names that would make a player look like somebody who runs the site. */
const RESERVED = ["admin", "administrator", "moderator", "mod", "support", "help", "staff", "official", "owner", "system", "root", "blizzard", "blizzardverse", "pip", "anonymous", "deleted", "null", "undefined"];

/** The same name however it is written: "Ravi K", "ravi-k" and "RAVI.K" are one player. */
export function nameKey(name: string): string {
  return name.normalize("NFKC").toLowerCase().replace(/[\s._-]+/g, "");
}

export function tidyName(name: string): string {
  return name.normalize("NFKC").trim().replace(/\s+/g, " ");
}

/** What is wrong with a name, in words for the player; null when it is fine. */
export function nameProblem(raw: string): string | null {
  const name = tidyName(raw);
  if ([...name].length < NAME_MIN || nameKey(name).length < NAME_MIN) return `Use at least ${NAME_MIN} letters or numbers.`;
  if ([...name].length > NAME_MAX) return `Use at most ${NAME_MAX} characters.`;
  if (name.includes("@")) return "Pick a player name, not an email address.";
  if (!NAME.test(name)) return "Use letters, numbers, spaces, dots, dashes and underscores.";
  if (RESERVED.includes(nameKey(name))) return "That name is reserved. Pick another one.";
  return null;
}

/** Length and the obvious mistakes. The server also checks lists of leaked passwords. */
export function passProblem(pass: string, name = ""): string | null {
  if (pass.length < PASS_MIN) return `Use at least ${PASS_MIN} characters.`;
  if (pass.length > PASS_MAX) return `Use at most ${PASS_MAX} characters.`;
  if (/^(.{1,3})\1+$/.test(pass)) return "That repeats itself. Mix it up a little.";
  const key = nameKey(name);
  if (key.length >= 4 && nameKey(pass).includes(key)) return "Leave your player name out of it.";
  return null;
}

/** Letters and digits nobody mixes up on paper. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
/** Turns random bytes into a recovery code such as K7QM2-9XTRA-PVB4C-83JNE. */
export function codeFrom(bytes: Uint8Array): string {
  const out: string[] = [];
  for (const b of bytes) if (out.length < 20 && b < CODE_ALPHABET.length * 8) out.push(CODE_ALPHABET[b % CODE_ALPHABET.length] ?? "A");
  return out.length < 20 ? "" : [0, 5, 10, 15].map((i) => out.slice(i, i + 5).join("")).join("-");
}
/** A code as people type it: any case, spaces or dashes anywhere, O for 0 and I for 1 never occur. */
export function tidyCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}
