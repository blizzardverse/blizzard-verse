import { defineConfig } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Gameplay tests for first-party games (batch A).
 * Run: PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers pnpm exec playwright test \
 *        --config tests/games/playwright.games.config.ts
 * Serves the repo root on 127.0.0.1:8090 (reuses a server already running there).
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");

export default defineConfig({
  testDir: here,
  testMatch: /batch-a\.spec\.ts$/,
  timeout: 90_000,
  workers: 3,
  reporter: [["list"]],
  outputDir: path.join(repoRoot, "test-results/games-batch-a"),
  use: { browserName: "chromium", headless: true },
  webServer: {
    command: "python3 -m http.server 8090 --bind 127.0.0.1",
    cwd: repoRoot,
    url: "http://127.0.0.1:8090/games/README.md",
    reuseExistingServer: true,
    timeout: 15_000,
  },
});
