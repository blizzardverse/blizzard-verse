import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import { appUrl, e2eServerEnv, loadE2eEnv } from "./tests/e2e/support/env";

/**
 * End-to-end journeys (tests/e2e). Requires MongoDB (MONGODB_URI) and Redis
 * (or E2E_RATE_LIMIT_DRIVER=memory); see tests/e2e/README.md.
 *
 *   pnpm test:e2e                 # build + start (production mode)
 *   E2E_DEV=1 pnpm test:e2e       # next dev instead
 *   pnpm exec playwright test --list
 *
 * Gameplay tests for the 10 games live in tests/games (separate configs).
 */
loadE2eEnv();
// Use a preinstalled browser cache only where one exists (CI sandboxes); otherwise Playwright's default (`pnpm exec playwright install chromium`).
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync("/opt/pw-browsers")) process.env.PLAYWRIGHT_BROWSERS_PATH = "/opt/pw-browsers";

const baseURL = appUrl();
const dev = process.env.E2E_DEV === "1";
const serverEnv = e2eServerEnv();

export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: "./test-results/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : process.env.CI ? 2 : 4,
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]] : [["list"]],
  use: {
    baseURL,
    browserName: "chromium",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts$/ },
    {
      name: "desktop",
      testMatch: /specs\/.*\.spec\.ts$/,
      grepInvert: /@mobile/,
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
    {
      name: "mobile",
      testMatch: /specs\/.*\.spec\.ts$/,
      grep: /@mobile/,
      dependencies: ["setup"],
      use: { ...devices["Pixel 7"], hasTouch: true, isMobile: true },
    },
  ],
  webServer: [
    {
      command: "pnpm storage:serve",
      // The storage server answers 404 for "/", so wait for the port instead of a URL.
      port: 3100,
      reuseExistingServer: true,
      timeout: 60_000,
      env: serverEnv,
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      command: dev ? "pnpm dev" : "pnpm build && pnpm start",
      url: `${baseURL}/api/health`,
      reuseExistingServer: true,
      timeout: dev ? 180_000 : 600_000,
      env: serverEnv,
      stdout: "ignore",
      stderr: "pipe",
    },
  ],
});
