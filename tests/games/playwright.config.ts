import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

/**
 * Every game in a real browser, without the app server or a database:
 *   pnpm test:games                        # all of it
 *   pnpm test:games -g gale-climb          # one game
 */
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync("/opt/pw-browsers")) process.env.PLAYWRIGHT_BROWSERS_PATH = "/opt/pw-browsers";

const PORT = Number(process.env.GAMES_PORT ?? 8090);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");

export default defineConfig({
  testDir: path.join(root, "tests"),
  testMatch: ["games/*.spec.ts", "monetization/*.spec.ts"],
  globalSetup: path.join(root, "tests/monetization/global-setup.ts"),
  outputDir: path.join(root, "test-results/games"),
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 3 : 2,
  // GitHub's machines have no graphics card and draw a few frames a second.
  timeout: process.env.CI ? 240_000 : 120_000,
  expect: { timeout: process.env.CI ? 45_000 : 15_000 },
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1280, height: 720 },
    screenshot: "only-on-failure",
    // Machines without a graphics card draw WebGL in software.
    launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] },
  },
  webServer: {
    command: `node scripts/build-games.mjs && pnpm exec tsx tests/games/server.ts ${PORT}`,
    cwd: root,
    url: `http://127.0.0.1:${PORT}/games/_harness/host.html`,
    reuseExistingServer: !process.env.CI,
    timeout: 90_000,
  },
});
