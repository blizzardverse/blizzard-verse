import next from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
// Frontend security rules (stream E owns the file).
import frontendSecurity from "./eslint/frontend-security.mjs";

const RAW_FETCH_MESSAGE = "Server code must use egressFetch (src/server/security/egress.ts): allowlist, DNS private-range check, timeout, size cap.";

const config = [
  ...next,
  ...nextTs,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "as", objectLiteralTypeAssertions: "allow-as-parameter" }],
      "no-restricted-syntax": ["error", { selector: "TSAsExpression > TSAnyKeyword", message: "Never use `as any`." }],
    },
  },
  {
    // Egress filtering: no raw fetch in server code or API routes (egress.ts is the single exception).
    files: ["src/server/**/*.{ts,tsx}", "src/app/api/**/*.{ts,tsx}", "src/instrumentation*.ts"],
    ignores: ["src/server/security/egress.ts"],
    rules: {
      "no-restricted-globals": ["error", { name: "fetch", message: RAW_FETCH_MESSAGE }],
      "no-restricted-properties": [
        "error",
        { object: "globalThis", property: "fetch", message: RAW_FETCH_MESSAGE },
        { object: "global", property: "fetch", message: RAW_FETCH_MESSAGE },
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "TSAsExpression > TSAnyKeyword", message: "Never use `as any`." },
        { selector: "CallExpression[callee.property.name='fetch'][callee.object.type='MemberExpression'][callee.object.property.name='client']", message: RAW_FETCH_MESSAGE },
      ],
      "no-restricted-imports": ["error", { paths: [{ name: "undici", message: RAW_FETCH_MESSAGE }, { name: "node-fetch", message: RAW_FETCH_MESSAGE }] }],
    },
  },
  ...(Array.isArray(frontendSecurity) ? frontendSecurity : [frontendSecurity]),
  { ignores: [".next/**", "node_modules/**", "games/**", "public/play/**", "dist-games/**", "playwright-report/**", "test-results/**", ".storage/**", ".data/**"] },
];
export default config;
