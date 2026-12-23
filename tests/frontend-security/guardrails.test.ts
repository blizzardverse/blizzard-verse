import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");
function* walk(dir: string): Generator<string> {
  for (const n of readdirSync(dir)) {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(ts|tsx|mjs)$/.test(n)) yield p;
  }
}
const files = [...walk(path.join(root, "src"))];
const rel = (p: string) => path.relative(root, p).split(path.sep).join("/");

/** Reviewed homes for each disabled security rule. Adding one requires a security review. */
const ALLOWED_DISABLES: Record<string, string[]> = {
  "bv-frontend/no-unsafe-html-sinks": ["src/components/ui/safe-html.tsx", "src/components/site/json-ld.tsx", "src/components/site/power-script.tsx"],
  "bv-frontend/no-wildcard-postmessage": ["src/components/site/player.tsx"],
  "bv-frontend/no-unsafe-href": [
    "src/components/ui/safe-link.tsx",
    "src/components/ui/third-party-frame.tsx",
    "src/components/site/player.tsx",
    "src/app/admin/(panel)/games/[id]/preview/page.tsx",
  ],
  "react/jsx-no-target-blank": ["src/components/ui/safe-link.tsx"],
};
const SECURITY_RULE = /^(bv-frontend\/|react\/(no-danger|jsx-no-script-url|jsx-no-target-blank|iframe-missing-sandbox)$|no-eval$|no-implied-eval$|no-new-func$|no-script-url$)/;

describe("security rule exceptions", () => {
  it("are justified (`-- reason`) and only in reviewed files", () => {
    const problems: string[] = [];
    for (const f of files) {
      const lines = readFileSync(f, "utf8").split("\n");
      lines.forEach((line, i) => {
        const m = /eslint-disable(?:-next-line|-line)?\s+([^*]*?)(?:\s+--\s*(.*?))?\s*(?:\*\/)?$/.exec(line);
        if (!m) return;
        const rules = (m[1] ?? "").split(",").map((r) => r.trim()).filter(Boolean);
        if (!rules.length && /eslint-disable(?!-)/.test(line)) problems.push(`${rel(f)}:${i + 1} blanket eslint-disable`);
        for (const r of rules) {
          if (!SECURITY_RULE.test(r)) continue;
          if (!m[2] || m[2].trim().length < 15) problems.push(`${rel(f)}:${i + 1} ${r} disabled without a justification`);
          if (!(ALLOWED_DISABLES[r] ?? []).includes(rel(f))) problems.push(`${rel(f)}:${i + 1} ${r} disabled outside the reviewed allowlist`);
        }
      });
    }
    expect(problems).toEqual([]);
  });

  it("client-safe server modules allowed in client code import only types", async () => {
    // @ts-expect-error -- plain .mjs
    const { CLIENT_SAFE_SERVER_MODULES } = (await import("../../eslint/frontend-security.mjs")) as { CLIENT_SAFE_SERVER_MODULES: string[] };
    for (const mod of CLIENT_SAFE_SERVER_MODULES) {
      const file = path.join(root, "src", `${mod.replace(/^@\//, "")}.ts`);
      const src = readFileSync(file, "utf8");
      const valueImports = src.split("\n").filter((l) => /^\s*import\s/.test(l) && !/^\s*import\s+type\s/.test(l));
      expect(valueImports, mod).toEqual([]);
      expect(src).not.toMatch(/process\.env|server-only/);
    }
  });

  it("no client code stores credentials in web storage or JS-readable cookies", () => {
    const offenders = files
      .filter((f) => !f.endsWith(".test.ts"))
      .filter((f) => /(localStorage|sessionStorage)\.setItem\([^)]*(token|csrf|secret|session|password)/i.test(readFileSync(f, "utf8")) || /document\.cookie\s*=/.test(readFileSync(f, "utf8")))
      .map(rel);
    expect(offenders).toEqual([]);
  });
});
