import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { isServerOnlyName, parseDotenv, scanDir, secretNeedles } from "../../scripts/check-client-bundle";

describe("check-client-bundle", () => {
  const env = parseDotenv(
    [
      "# comment",
      "SESSION_SECRET=s3cr3t-session-value-123456",
      'MONGODB_URI="mongodb+srv://u:p@cluster0.example.mongodb.net/db"',
      "DATA_ENCRYPTION_KEYS=k1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA,k2:BBBBBBBBBBBBBBBBBBBBBBBB",
      "NEXT_PUBLIC_SITE_NAME=BlizzardVerse-public",
      "APP_URL=https://blizzardverse.example",
    ].join("\n"),
  );

  it("classifies server-only names", () => {
    expect(isServerOnlyName("SESSION_SECRET")).toBe(true);
    expect(isServerOnlyName("RESEND_API_KEY")).toBe(true);
    expect(isServerOnlyName("NEXT_PUBLIC_SITE_NAME")).toBe(false);
    expect(isServerOnlyName("APP_URL")).toBe(false);
  });

  it("finds leaked env values, source maps and secret patterns", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "bv-bundle-"));
    mkdirSync(path.join(dir, "chunks"));
    writeFileSync(path.join(dir, "chunks/a.js"), 'console.log("ok BlizzardVerse-public https://blizzardverse.example")');
    writeFileSync(path.join(dir, "chunks/b.js"), 'const k="BBBBBBBBBBBBBBBBBBBBBBBB";\n//# sourceMappingURL=b.js.map');
    writeFileSync(path.join(dir, "chunks/b.js.map"), "{}");
    writeFileSync(path.join(dir, "chunks/c.js"), 'x="-----BEGIN PRIVATE KEY-----"; y="mongodb://h/db"');
    const findings = scanDir(dir, secretNeedles(env));
    const by = (f: string) => findings.filter((x) => x.file.endsWith(f)).map((x) => `${x.kind}:${x.detail}`);
    expect(by("a.js")).toEqual([]);
    expect(by("b.js")).toEqual(expect.arrayContaining(["env-value:value of DATA_ENCRYPTION_KEYS", "source-map:sourceMappingURL comment"]));
    expect(by("b.js.map")).toContain("source-map:source map file shipped to the browser");
    expect(by("c.js")).toEqual(expect.arrayContaining(["secret-pattern:PEM private key", "secret-pattern:MongoDB connection string"]));
    // findings never contain the secret itself
    expect(JSON.stringify(findings)).not.toContain("BBBBBBBB");
  });
});
