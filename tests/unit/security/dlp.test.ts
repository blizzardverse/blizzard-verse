import { describe, expect, it } from "vitest";
import { assertNoSensitiveFields, redactString, redactValue, sanitizeErrorMessage } from "@/server/security/dlp";

describe("DLP value redaction", () => {
  const cases: [string, string, RegExp][] = [
    ["email", "login failed for alice.smith+x@example.co.uk now", /for \[email\] now/],
    ["ipv4", "client 203.0.113.42 blocked", /client \[ip\] blocked/],
    ["ipv6", "client 2001:db8:85a3::8a2e:370:7334 blocked", /client \[ip\] blocked/],
    ["ipv6 loopback", "from fe80::1%eth0", /from \[ip\]%eth0/],
    ["bearer", "Authorization: Bearer abc.DEF-123_xyz", /Bearer \[redacted\]/],
    ["jwt", "token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c", /token \[jwt\]/],
    ["mongodb creds", "connect mongodb+srv://appUser:S3cr3t!@cluster0.abcd.mongodb.net/db failed", /mongodb\+srv:\/\/\[credentials\]@cluster0/],
    ["redis creds", "redis error rediss://default:hunter2pass@redis.example.com:6380", /rediss:\/\/\[credentials\]@redis/],
    ["aws key id", "key AKIAIOSFODNN7EXAMPLE used", /key \[aws-key-id\] used/],
    ["aws secret", "secret wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY end", /secret \[secret\] end/],
    ["long hex", "r2 key 3f5a9c0e7b1d24f68a0c3e5b7d9f1a2c4e6b8d0f2a4c6e8b end", /r2 key \[hex\] end/],
    ["base64url secret", "salt Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MEFCQ0RFRkdISUpL", /salt \[secret\]/],
  ];
  for (const [name, input, expected] of cases) {
    it(`masks ${name}`, () => expect(redactString(input)).toMatch(expected));
  }

  it("keeps ordinary text, timestamps, ObjectIds and paths", () => {
    const s = "at 10:52:33 game 65a1f0c2b3d4e5f6a7b8c9d0 games/65a1f0c2/index.html v1.2.3";
    expect(redactString(s)).toBe(s);
  });

  it("redacts nested values and secret-like keys, sanitizes errors", () => {
    const out = redactValue({ user: { email: "a@b.io", password: "x" }, list: ["1.2.3.4"], err: new Error("failed mongodb://u:p@h:27017/x") });
    expect(out).toEqual({ user: { email: "[email]", password: "[redacted]" }, list: ["[ip]"], err: { name: "Error", message: "failed mongodb://[redacted]" } });
  });

  it("strips whole connection strings from driver errors", () => {
    expect(sanitizeErrorMessage("MongoServerSelectionError: connect ECONNREFUSED mongodb://127.0.0.1:27017/?tls=true")).not.toMatch(/127\.0\.0\.1|27017/);
  });
});

describe("assertNoSensitiveFields", () => {
  it("passes clean objects and reports nested offenders", () => {
    expect(() => assertNoSensitiveFields({ id: "1", items: [{ title: "x" }] })).not.toThrow();
    expect(() => assertNoSensitiveFields({ items: [{ nested: { passwordHash: "h" } }], createdBy: "x" })).toThrow(/\$\.items\[0\]\.nested\.passwordHash.*\$\.createdBy/);
  });
});
