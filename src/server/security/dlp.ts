import "server-only";

/**
 * Data-loss prevention helpers (pure, no imports so the logger can use them).
 *
 * - `redactString` masks sensitive VALUES wherever they appear: email
 *   addresses, IPv4/IPv6 addresses, bearer tokens, JWT-like strings,
 *   credentials in connection strings (mongodb/redis/amqp/http basic auth),
 *   AWS access key ids, and long hex/base64 secrets.
 * - `redactValue` applies key-based and value-based redaction recursively.
 * - `sanitizeErrorMessage` strips whole connection strings from driver errors.
 * - `assertNoSensitiveFields` guards public DTOs against leaking internal fields.
 */

/** Keys whose values never reach logs, matched case-insensitively anywhere in the key. */
export const SENSITIVE_KEY = /pass(word)?|token|secret|cookie|authorization|session|otp|totp|resetlink|api[-_]?key|private[-_]?key|credential|signature|encrypted/i;

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const IPV4 = /(?<![\d.])(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}(?![\d.])/g;
/** IPv6 with "::" compression, or 5+ hex groups (keeps "10:52:33" timestamps intact). */
const H = "[0-9A-Fa-f]{1,4}";
// Built from the constant above only; every repetition is bounded, so matching stays linear.
// nosemgrep: detect-redos, detect-non-literal-regexp
const IPV6 = new RegExp(
  `(?<![0-9A-Fa-f:])(?:::ffff:\\d{1,3}(?:\\.\\d{1,3}){3}|(?:${H}:){1,6}:${H}(?::${H}){0,5}|(?:${H}:){2,7}:|::(?:${H}:){0,6}${H}|(?:${H}:){4,7}${H})(?![0-9A-Fa-f:])`,
  "g",
);
const BEARER = /\b(Bearer|Basic|Token)\s+[A-Za-z0-9\-._~+/]+=*/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g;
const URI_CREDENTIALS = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]*:[^\s/@]*@/gi;
const MONGO_USER = /\b(mongodb(?:\+srv)?:\/\/)[^\s/@]+@/gi;
const AWS_KEY_ID = /\b(?:AKIA|ASIA|AGPA|AIDA|AROA|ANPA)[A-Z0-9]{16}\b/g;
const LONG_HEX = /\b[0-9a-fA-F]{32,}\b/g;
/** Candidate base64/base64url runs; filtered by `looksRandom`. */
const LONG_B64 = /[A-Za-z0-9+/_-]{32,}={0,2}/g;
const CONNECTION_STRING = /\b(mongodb(?:\+srv)?|rediss?|postgres(?:ql)?|mysql|amqps?):\/\/[^\s"'<>]+/gi;

function looksRandom(s: string): boolean {
  const core = s.replace(/=+$/, "");
  if (!/[A-Z]/.test(core) || !/[a-z]/.test(core) || !/\d/.test(core)) return false;
  // Paths ("games/abc/index.html") and words separated by "/" are not secrets.
  if (core.includes("/")) {
    if (core.length < 40) return false;
    if (core.split("/").some((seg) => /^[a-z]{3,}$/.test(seg))) return false;
  }
  return true;
}

export function redactString(input: string): string {
  return input
    .replace(MONGO_USER, "$1[credentials]@")
    .replace(URI_CREDENTIALS, "$1[credentials]@")
    .replace(JWT, "[jwt]")
    .replace(BEARER, "$1 [redacted]")
    .replace(EMAIL, "[email]")
    .replace(AWS_KEY_ID, "[aws-key-id]")
    .replace(LONG_HEX, "[hex]")
    .replace(LONG_B64, (m) => (looksRandom(m) ? "[secret]" : m))
    .replace(IPV6, "[ip]")
    .replace(IPV4, "[ip]");
}

/** Error text safe for logs/responses: connection strings removed entirely, then value redaction. */
export function sanitizeErrorMessage(message: string): string {
  return redactString(message.replace(CONNECTION_STRING, "$1://[redacted]")).slice(0, 2000);
}

export function redactValue(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return redactString(value);
  if (value === null || typeof value !== "object") return value;
  if (depth >= 6) return "[truncated]";
  if (value instanceof Error) return { name: value.name, message: sanitizeErrorMessage(value.message) };
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.slice(0, 100).map((v) => redactValue(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = SENSITIVE_KEY.test(k) ? "[redacted]" : redactValue(v, depth + 1);
  return out;
}

/** Fields that must never appear in a public (unauthenticated) DTO, at any depth. */
export const FORBIDDEN_PUBLIC_KEYS = ["passwordHash", "email", "ipHash", "ipEncrypted", "anonIdHash", "tokenHash", "secret", "createdBy", "updatedBy", "uploadedBy", "actorId", "actorEmail", "mfa"] as const;

/** Throws when `obj` (recursively) contains a forbidden key. Returns the offending paths otherwise none. */
export function assertNoSensitiveFields(obj: unknown, forbidden: readonly string[] = FORBIDDEN_PUBLIC_KEYS, path = "$"): void {
  const lower = new Set(forbidden.map((k) => k.toLowerCase()));
  const found: string[] = [];
  const walk = (v: unknown, p: string, depth: number) => {
    if (v === null || typeof v !== "object" || depth > 12) return;
    if (Array.isArray(v)) {
      v.forEach((item, i) => walk(item, `${p}[${i}]`, depth + 1));
      return;
    }
    for (const [k, child] of Object.entries(v)) {
      if (lower.has(k.toLowerCase())) found.push(`${p}.${k}`);
      walk(child, `${p}.${k}`, depth + 1);
    }
  };
  walk(obj, path, 0);
  if (found.length > 0) throw new Error(`Sensitive fields in public output: ${found.join(", ")}`);
}
