import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/**
 * UI motion unit tests (pure helpers in src/components/motion/lib.ts + static guardrails).
 *   pnpm exec vitest run --config tests/ui-motion/vitest.config.ts
 * Browser checks (reduced motion, CLS, console): tests/ui-motion/motion-lab.spec.ts (Playwright).
 */
const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: r("../.."),
  resolve: { alias: [{ find: /^@\/(.*)$/, replacement: `${r("../../src/")}$1` }] },
  test: { environment: "node", include: ["tests/ui-motion/**/*.test.ts"], testTimeout: 30_000 },
});
