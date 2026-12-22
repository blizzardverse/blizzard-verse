import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/**
 * Frontend security unit tests (pure functions; no DOM — jsdom isn't installed).
 *   pnpm exec vitest run --config tests/frontend-security/vitest.config.ts
 * DOM-level sanitizer tests: tests/frontend-security/browser.spec.ts (Playwright).
 */
const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: r("../.."),
  resolve: { alias: [{ find: /^@\/(.*)$/, replacement: `${r("../../src/")}$1` }] },
  test: { environment: "node", include: ["tests/frontend-security/**/*.test.ts"], testTimeout: 60_000 },
});
