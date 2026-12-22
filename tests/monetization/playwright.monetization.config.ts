import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Browsers are preinstalled here in CI/dev containers.
// Use a preinstalled browser cache only where one exists (CI sandboxes); otherwise Playwright's default (`pnpm exec playwright install chromium`).
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync("/opt/pw-browsers")) process.env.PLAYWRIGHT_BROWSERS_PATH = "/opt/pw-browsers";

const PORT = Number(process.env.MONETIZATION_PORT || 8093);
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");

export default defineConfig({
  testDir: here,
  globalSetup: path.join(here, "global-setup.ts"),
  testMatch: /h5-host.spec.ts$/,
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 720 },
  },
  projects: [{ name: "chromium", use: { browserName: "chromium", viewport: { width: 1280, height: 720 } } }],
  webServer: {
    command: `python3 -m http.server ${PORT} --bind 127.0.0.1`,
    cwd: repoRoot,
    url: `http://127.0.0.1:${PORT}/games/_harness/host.html`,
    reuseExistingServer: true,
    timeout: 20_000,
  },
});
