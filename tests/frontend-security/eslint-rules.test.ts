import { describe, expect, it } from "vitest";
import { Linter } from "eslint";
import nextTs from "eslint-config-next/typescript";
// @ts-expect-error -- plain .mjs config fragment without type declarations
import frontendSecurity, { plugin } from "../../eslint/frontend-security.mjs";

type Msg = { ruleId: string | null };
const linter = new Linter({ configType: "flat" });
// Reuse the TypeScript parser that eslint-config-next already wires up (no direct dependency needed).
const tsParser = (nextTs as Array<{ languageOptions?: { parser?: unknown } }>).find((c) => c.languageOptions?.parser)?.languageOptions?.parser;

function lint(code: string, filename = "src/components/public/x.tsx"): string[] {
  const config = [
    { files: ["**/*.{ts,tsx}"], languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } } },
    {
      files: ["**/*.{ts,tsx}"],
      plugins: { "bv-frontend": plugin },
      rules: Object.fromEntries(Object.keys((plugin as { rules: Record<string, unknown> }).rules).map((r) => [`bv-frontend/${r}`, r === "no-server-imports-in-client" ? ["error", { allow: ["@/server/services/admin/constants"] }] : "error"])),
    },
  ];
  return (linter.verify(code, config as Linter.Config[], { filename }) as Msg[]).map((m) => m.ruleId ?? "parse-error");
}

describe("bv-frontend rules", () => {
  const cases: Array<[string, string, string?]> = [
    ["el.innerHTML = x;", "no-unsafe-html-sinks"],
    ["el.insertAdjacentHTML('beforeend', x);", "no-unsafe-html-sinks"],
    ["document.write(x);", "no-unsafe-html-sinks"],
    ["new DOMParser().parseFromString(x, 'text/html');", "no-unsafe-html-sinks"],
    ["const a = <div dangerouslySetInnerHTML={{ __html: x }} />;", "no-unsafe-html-sinks"],
    ["const a = <Tag dangerouslySetInnerHTML={{ __html: x }} />;", "no-unsafe-html-sinks"],
    ["const a = <iframe srcDoc={x} sandbox='' />;", "no-unsafe-html-sinks"],
    ["window.location = url;", "no-unsafe-navigation"],
    ["location.href = url;", "no-unsafe-navigation"],
    ["window.location.assign(url);", "no-unsafe-navigation"],
    ["window.open(url);", "no-unsafe-navigation"],
    ["router.push(props.href);", "no-unsafe-navigation"],
    ["localStorage.setItem('a', b);", "no-direct-web-storage"],
    ["window.sessionStorage.getItem('a');", "no-direct-web-storage"],
    ["const c = document.cookie;", "no-direct-web-storage"],
    ["indexedDB.open('x');", "no-direct-web-storage"],
    ["w.postMessage(m, '*');", "no-wildcard-postmessage"],
    ["w.postMessage(m, { targetOrigin: '*' });", "no-wildcard-postmessage"],
    ['"use client";\nconst s = process.env.SESSION_SECRET;', "no-server-env-in-client"],
    ['"use client";\nconst { A } = process.env;', "no-server-env-in-client"],
    ['"use client";\nimport { db } from "@/server/db/client";', "no-server-imports-in-client"],
    ['"use client";\nimport { env } from "@/config/env";', "no-server-imports-in-client"],
    ['import { x } from "@/server/x";', "no-server-imports-in-client", "src/lib/client/x.ts"],
    ["Object.assign(target, untrusted);", "no-unsafe-merge"],
    ["_.merge(a, b);", "no-unsafe-merge"],
    ["JSON.parse(text);", "no-raw-json-parse"],
    ["const a = <a href={item.href}>x</a>;", "no-unsafe-href"],
    ["const a = <iframe src={u} sandbox='' />;", "no-unsafe-href"],
    ['const a = <form method="get" action="/api/delete" />;', "no-get-mutation"],
  ];
  it.each(cases)("%s → %s", (code, rule, file) => {
    expect(lint(code, file)).toContain(`bv-frontend/${rule}`);
  });

  const ok: Array<[string, string?]> = [
    ["el.textContent = x;"],
    ["location.assign('/admin/login');"],
    ["router.push(`/games/${slug}`);"],
    ["router.push('/search');"],
    ["w.postMessage(m, 'https://games.example');"],
    ['"use client";\nconst d = process.env.NODE_ENV; const p = process.env.NEXT_PUBLIC_APP_URL;'],
    ["const s = process.env.SESSION_SECRET;", "src/server/x.ts"],
    ['"use client";\nimport type { Doc } from "@/server/models/types";'],
    ['"use client";\nimport { AD_SLOT_INFO } from "@/server/services/admin/constants";'],
    ['import { db } from "@/server/db/client";', "src/app/(public)/page.tsx"],
    ["Object.assign({}, { a: 1 });"],
    ["const a = <a href={`/games/${slug}`}>x</a>;"],
    ["const a = <a href={safeHref(x) ?? undefined}>x</a>;"],
    ["const a = <a href={`mailto:${email}`}>x</a>;"],
    ['const a = <form method="get" action="/search" />;'],
    ["const o = { localStorage: 1 }; o.localStorage;"],
  ];
  it.each(ok)("allows %s", (code, file) => {
    expect(lint(code, file).filter((r) => r.startsWith("bv-frontend/") || r === "parse-error")).toEqual([]);
  });

  it("exports a flat-config array that registers the plugin", () => {
    expect(Array.isArray(frontendSecurity)).toBe(true);
    const first = (frontendSecurity as Array<{ plugins?: Record<string, unknown>; rules?: Record<string, unknown> }>)[0];
    expect(first?.plugins?.["bv-frontend"]).toBe(plugin);
    expect(first?.rules?.["react/jsx-no-target-blank"]).toBeDefined();
    expect(first?.rules?.["react/jsx-no-script-url"]).toBeDefined();
  });
});
