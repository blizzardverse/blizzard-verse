import { describe, expect, it } from "vitest";
import { canonicalJson, computeEntryHash, GENESIS_HASH, verifyChain, type ChainableEntry } from "@/server/security/audit-chain";

function build(n: number): ChainableEntry[] {
  const out: ChainableEntry[] = [];
  let prev = GENESIS_HASH;
  for (let i = 1; i <= n; i++) {
    const e: ChainableEntry = {
      _id: i.toString(16).padStart(24, "0"),
      seq: i,
      actorId: null,
      actorEmail: "admin@example.com",
      action: i % 2 ? "game.publish" : "auth.login.success",
      targetType: "game",
      targetId: `g${i}`,
      meta: { n: i, ok: true },
      ipHash: `hash${i}`,
      ipEncrypted: `v1:k1:iv:tag:${i}`,
      prevHash: prev,
      hash: null,
      createdAt: new Date(Date.UTC(2026, 11, 9, 10, 0, i)),
    };
    e.hash = computeEntryHash(e);
    prev = e.hash;
    out.push(e);
  }
  return out;
}

describe("audit hash chain", () => {
  it("canonical JSON is key-order independent", () => {
    expect(canonicalJson({ b: 1, a: { d: new Date(0), c: undefined } })).toBe(canonicalJson({ a: { c: null, d: new Date(0) }, b: 1 }));
  });

  it("verifies an intact chain from genesis", () => {
    const r = verifyChain(build(5), { hash: GENESIS_HASH, seq: 0 });
    expect(r.ok).toBe(true);
    expect(r.checked).toBe(5);
    expect(r.headSeq).toBe(5);
  });

  it("ignores re-encryption of ipEncrypted (key rotation)", () => {
    const c = build(3);
    const second = c[1];
    if (second) second.ipEncrypted = "v1:k2:other:ciphertext:x";
    expect(verifyChain(c, { hash: GENESIS_HASH, seq: 0 }).ok).toBe(true);
  });

  it("detects an edited field", () => {
    const c = build(4);
    const e = c[2];
    if (e) e.meta = { n: 999, ok: true };
    const r = verifyChain(c, { hash: GENESIS_HASH, seq: 0 });
    expect(r.ok).toBe(false);
    expect(r.issues).toContainEqual(expect.objectContaining({ kind: "hash_mismatch", seq: 3 }));
  });

  it("detects a re-hashed edit through the broken link", () => {
    const c = build(4);
    const e = c[1];
    if (!e) throw new Error("fixture");
    e.action = "nothing.to.see";
    e.hash = computeEntryHash(e);
    const r = verifyChain(c, { hash: GENESIS_HASH, seq: 0 });
    expect(r.issues).toContainEqual(expect.objectContaining({ kind: "broken_link", seq: 3 }));
  });

  it("detects deletion in the middle and reordering", () => {
    const c = build(5);
    const deleted = [...c.slice(0, 2), ...c.slice(3)];
    const r1 = verifyChain(deleted, { hash: GENESIS_HASH, seq: 0 });
    expect(r1.issues.map((i) => i.kind)).toEqual(expect.arrayContaining(["broken_link", "seq_gap"]));
    const swapped = [c[0], c[2], c[1], c[3]].filter((x): x is ChainableEntry => Boolean(x));
    expect(verifyChain(swapped, { hash: GENESIS_HASH, seq: 0 }).ok).toBe(false);
  });

  it("detects deletion of the first entry against the genesis anchor and missing hashes", () => {
    const c = build(3);
    expect(verifyChain(c.slice(1), { hash: GENESIS_HASH, seq: 0 }).ok).toBe(false);
    const d = build(2);
    const first = d[0];
    if (first) first.hash = null;
    expect(verifyChain(d).issues.map((i) => i.kind)).toContain("missing_hash");
  });

  it("verifies a window using the preceding entry as anchor", () => {
    const c = build(6);
    const anchor = c[2];
    if (!anchor?.hash) throw new Error("fixture");
    expect(verifyChain(c.slice(3), { hash: anchor.hash, seq: 3 }).ok).toBe(true);
  });
});
