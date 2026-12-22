import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env, parseKeyring, type KeyringEntry } from "@/config/env";

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hmac(secret: string, value: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/** Stable, salted, non-reversible hash for anonymous ids and IPs. */
export function anonHash(value: string): string {
  return hmac(env().ANON_ID_SALT, value).slice(0, 32);
}

/* -------------------------------------------------------------------------- */
/*  Encryption at rest                                                         */
/* -------------------------------------------------------------------------- */
/**
 * AES-256-GCM with a keyring and associated data (AAD).
 *
 *   ciphertext = "v1:<kid>:<iv b64url>:<tag b64url>:<data b64url>"
 *
 * - Keyring from DATA_ENCRYPTION_KEYS (`kid:base64key,...`), first entry = active key.
 *   Old keys stay listed (decrypt-only) until `reencryptAll` (key-rotation.ts) has
 *   moved every record to the active key; then they are removed from the env.
 * - AAD = `bv:<purpose>`, so a ciphertext copied from one field to another
 *   (e.g. an audit IP into an MFA secret) fails authentication.
 * - Legacy format "<iv>.<tag>.<data>" (key derived from SESSION_SECRET, no AAD) still
 *   decrypts so existing MFA secrets keep working; `reencrypt` upgrades them.
 * - Development without DATA_ENCRYPTION_KEYS: a "dev" key is derived from SESSION_SECRET
 *   (warned once). Production requires the env var (src/config/env.ts).
 */
export const DEFAULT_PURPOSE = "secret";
const VERSION = "v1";

export interface Keyring {
  active: KeyringEntry;
  byKid: ReadonlyMap<string, Buffer>;
  /** Key for the legacy pre-keyring format (derived from SESSION_SECRET). */
  legacy: Buffer | null;
}

export class DecryptionError extends Error {}

export function buildKeyring(entries: KeyringEntry[], legacy: Buffer | null): Keyring {
  const first = entries[0];
  if (!first) throw new Error("Keyring is empty");
  return { active: first, byKid: new Map(entries.map((e) => [e.kid, e.key])), legacy };
}

function legacyKey(sessionSecret: string): Buffer {
  return createHash("sha256").update(`bv-enc:${sessionSecret}`).digest();
}

let cachedRing: { source: string; ring: Keyring } | undefined;
let warnedDevKey = false;

/** The process keyring, derived from env (cached per env value). */
export function keyring(): Keyring {
  const e = env();
  const source = `${e.DATA_ENCRYPTION_KEYS ?? ""}|${e.SESSION_SECRET}`;
  if (cachedRing?.source === source) return cachedRing.ring;
  let entries: KeyringEntry[];
  if (e.DATA_ENCRYPTION_KEYS) {
    entries = parseKeyring(e.DATA_ENCRYPTION_KEYS);
  } else {
    if (e.NODE_ENV === "production" && e.APP_ENV !== "test") throw new Error("DATA_ENCRYPTION_KEYS is required in production");
    if (!warnedDevKey && e.NODE_ENV !== "test") {
      warnedDevKey = true;
      // Not via logger: logger -> crypto would be circular in tests; this is a dev-only notice.
      console.warn(JSON.stringify({ level: "warn", msg: "data_encryption_dev_key", detail: "DATA_ENCRYPTION_KEYS unset; using a development key derived from SESSION_SECRET" }));
    }
    entries = [{ kid: "dev", key: createHash("sha256").update(`bv-dek-dev:${e.SESSION_SECRET}`).digest() }];
  }
  const ring = buildKeyring(entries, legacyKey(e.SESSION_SECRET));
  cachedRing = { source, ring };
  return ring;
}

function aad(purpose: string): Buffer {
  return Buffer.from(`bv:${purpose}`, "utf8");
}

/** Pure: encrypt with the ring's active key. */
export function encryptWith(ring: Keyring, plain: string, purpose: string = DEFAULT_PURPOSE): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", ring.active.key, iv);
  cipher.setAAD(aad(purpose));
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [VERSION, ring.active.kid, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), enc.toString("base64url")].join(":");
}

function gcmDecrypt(key: Buffer, iv: string, tag: string, data: string, additional: Buffer | null): string {
  const ivBuf = Buffer.from(iv, "base64url");
  const tagBuf = Buffer.from(tag, "base64url");
  if (ivBuf.length !== 12 || tagBuf.length !== 16) throw new DecryptionError("Malformed ciphertext");
  const decipher = createDecipheriv("aes-256-gcm", key, ivBuf, { authTagLength: 16 });
  if (additional) decipher.setAAD(additional);
  decipher.setAuthTag(tagBuf);
  try {
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new DecryptionError("Ciphertext failed authentication (wrong key, purpose or tampered data)");
  }
}

/** Key id of a ciphertext, "legacy" for the pre-keyring format, null when unrecognized. */
export function ciphertextKid(payload: string): string | null {
  const parts = payload.split(":");
  if (parts.length === 5 && parts[0] === VERSION && parts[1]) return parts[1];
  if (payload.split(".").length === 3) return "legacy";
  return null;
}

/** Pure: decrypt with any key in the ring (or the legacy key). */
export function decryptWith(ring: Keyring, payload: string, purpose: string = DEFAULT_PURPOSE): string {
  const parts = payload.split(":");
  if (parts.length === 5 && parts[0] === VERSION) {
    const [, kid, iv, tag, data] = parts;
    if (!kid || !iv || !tag || data === undefined) throw new DecryptionError("Malformed ciphertext");
    const key = ring.byKid.get(kid);
    if (!key) throw new DecryptionError(`Unknown encryption key id "${kid}"`);
    return gcmDecrypt(key, iv, tag, data, aad(purpose));
  }
  const legacy = payload.split(".");
  if (legacy.length === 3 && ring.legacy) {
    const [iv, tag, data] = legacy;
    if (!iv || !tag || data === undefined) throw new DecryptionError("Malformed secret");
    return gcmDecrypt(ring.legacy, iv, tag, data, null);
  }
  throw new DecryptionError("Malformed secret");
}

/** True when the ciphertext should be rewritten under the active key. */
export function needsReencrypt(ring: Keyring, payload: string): boolean {
  return ciphertextKid(payload) !== ring.active.kid;
}

/** Pure: decrypt (any known key / legacy) and re-encrypt under the active key. Returns the input unchanged if already current. */
export function reencryptWith(ring: Keyring, payload: string, purpose: string = DEFAULT_PURPOSE): string {
  if (!needsReencrypt(ring, payload)) {
    decryptWith(ring, payload, purpose); // still verify it authenticates
    return payload;
  }
  return encryptWith(ring, decryptWith(ring, payload, purpose), purpose);
}

/** AES-256-GCM for small secrets at rest (TOTP seeds, audit IPs). `purpose` binds the ciphertext to its field. */
export function encryptSecret(plain: string, purpose: string = DEFAULT_PURPOSE): string {
  return encryptWith(keyring(), plain, purpose);
}

export function decryptSecret(payload: string, purpose: string = DEFAULT_PURPOSE): string {
  return decryptWith(keyring(), payload, purpose);
}

export function reencrypt(payload: string, purpose: string = DEFAULT_PURPOSE): string {
  return reencryptWith(keyring(), payload, purpose);
}
