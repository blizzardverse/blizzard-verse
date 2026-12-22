import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

/**
 * Motion checks in real Chromium against the dev-only /motion-lab route (no DB needed).
 *   PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers pnpm exec playwright test --config tests/ui-motion/playwright.config.ts
 * Reuses a dev server on MOTION_LAB_PORT (default 3210) or starts one. Do not run while
 * another `next build` is running in the same checkout.
 */
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync("/opt/pw-browsers")) process.env.PLAYWRIGHT_BROWSERS_PATH = "/opt/pw-browsers";
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");
const port = Number(process.env.MOTION_LAB_PORT ?? 3210);

export default defineConfig({
  testDir: here,
  testMatch: /\.spec\.ts$/,
  outputDir: path.join(repoRoot, "test-results/ui-motion/artifacts"),
  timeout: 60_000,
  workers: 2,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${port}`, browserName: "chromium", headless: true },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "mobile", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: `pnpm exec next dev -p ${port}`,
    cwd: repoRoot,
    url: `http://localhost:${port}/motion-lab`,
    reuseExistingServer: true,
    timeout: 180_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
