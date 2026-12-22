import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseKeyring } from "@/config/env";
import { buildKeyring, ciphertextKid, decryptWith, DecryptionError, encryptWith, needsReencrypt, reencryptWith } from "@/server/security/crypto";

const k = () => randomBytes(32).toString("base64");
const legacyKey = (secret: string) => createHash("sha256").update(`bv-enc:${secret}`).digest();

function legacyEncrypt(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv.toString("base64url"), c.getAuthTag().toString("base64url"), enc.toString("base64url")].join(".");
}

describe("keyring parsing", () => {
  it("parses kid:base64 entries, first is active", () => {
    const ring = parseKeyring(`k2:${k()}, k1:${k()}`);
    expect(ring.map((e) => e.kid)).toEqual(["k2", "k1"]);
  });
  it("rejects wrong key sizes, duplicates and bad ids", () => {
    expect(() => parseKeyring(`k1:${randomBytes(16).toString("base64")}`)).toThrow(/32 bytes/);
    const key = k();
    expect(() => parseKeyring(`k1:${key},k1:${key}`)).toThrow(/duplicate/);
    expect(() => parseKeyring(`bad id:${key}`)).toThrow(/invalid key id/);
    expect(() => parseKeyring("")).toThrow();
  });
});

describe("encryption at rest", () => {
  const secret = "session-secret-for-tests-0123456789abcdef";
  const ring1 = buildKeyring(parseKeyring(`k1:${k()}`), legacyKey(secret));

  it("round-trips with the v1:<kid> format", () => {
    const ct = encryptWith(ring1, "JBSWY3DPEHPK3PXP", "mfa");
    expect(ct).toMatch(/^v1:k1:[\w-]+:[\w-]+:[\w-]*$/);
    expect(ciphertextKid(ct)).toBe("k1");
    expect(decryptWith(ring1, ct, "mfa")).toBe("JBSWY3DPEHPK3PXP");
  });

  it("fails authentication when the purpose (AAD) differs", () => {
    const ct = encryptWith(ring1, "203.0.113.7", "audit-ip:aaa");
    expect(() => decryptWith(ring1, ct, "audit-ip:bbb")).toThrow(DecryptionError);
    expect(() => decryptWith(ring1, ct)).toThrow(DecryptionError);
  });

  it("detects tampering", () => {
    const ct = encryptWith(ring1, "hello");
    const parts = ct.split(":");
    const data = Buffer.from(parts[4] ?? "", "base64url");
    data[0] = (data[0] ?? 0) ^ 1;
    parts[4] = data.toString("base64url");
    expect(() => decryptWith(ring1, parts.join(":"))).toThrow(DecryptionError);
  });

  it("rotates: new active key, old key still decrypts, reencrypt moves to the active kid", () => {
    const old = encryptWith(ring1, "seed", "mfa");
    const k1 = ring1.byKid.get("k1");
    if (!k1) throw new Error("missing k1");
    const ring2 = buildKeyring([{ kid: "k2", key: randomBytes(32) }, { kid: "k1", key: k1 }], ring1.legacy);
    expect(decryptWith(ring2, old, "mfa")).toBe("seed");
    expect(needsReencrypt(ring2, old)).toBe(true);
    const rotated = reencryptWith(ring2, old, "mfa");
    expect(ciphertextKid(rotated)).toBe("k2");
    expect(needsReencrypt(ring2, rotated)).toBe(false);
    expect(reencryptWith(ring2, rotated, "mfa")).toBe(rotated);
    // Once k1 is removed, only rotated values decrypt.
    const ring3 = buildKeyring([{ kid: "k2", key: ring2.active.key }], null);
    expect(decryptWith(ring3, rotated, "mfa")).toBe("seed");
    expect(() => decryptWith(ring3, old, "mfa")).toThrow(/Unknown encryption key id/);
  });

  it("decrypts the legacy SESSION_SECRET format and upgrades it", () => {
    const legacy = legacyEncrypt("OLDSEED", legacyKey(secret));
    expect(ciphertextKid(legacy)).toBe("legacy");
    expect(decryptWith(ring1, legacy)).toBe("OLDSEED");
    const upgraded = reencryptWith(ring1, legacy);
    expect(ciphertextKid(upgraded)).toBe("k1");
    expect(decryptWith(ring1, upgraded)).toBe("OLDSEED");
  });

  it("rejects malformed payloads", () => {
    expect(() => decryptWith(ring1, "garbage")).toThrow(DecryptionError);
    expect(() => decryptWith(ring1, "v1:k1:a:b:c")).toThrow(DecryptionError);
  });
});
