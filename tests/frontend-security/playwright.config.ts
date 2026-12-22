import { defineConfig } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * DOM-level sanitizer tests in real Chromium (no app server, no DB).
 *   PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers pnpm exec playwright test --config tests/frontend-security/playwright.config.ts
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");

export default defineConfig({
  testDir: here,
  testMatch: /browser\.spec\.ts$/,
  timeout: 60_000,
  workers: 1,
  reporter: [["list"]],
  outputDir: path.join(repoRoot, "test-results/frontend-security"),
  use: { browserName: "chromium", headless: true },
});
