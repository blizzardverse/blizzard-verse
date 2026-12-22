import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@\/(.*)$/, replacement: `${r("./src/")}$1` },
      // `server-only` throws outside the react-server condition; tests run server code directly.
      { find: /^server-only$/, replacement: r("./tests/helpers/server-only.ts") },
    ],
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts", "tests/frontend-security/**/*.test.ts", "src/**/*.test.ts"],
    setupFiles: ["tests/helpers/setup-env.ts"],
    testTimeout: 20_000,
    hookTimeout: 30_000,
    // Integration files each use their own database; keep them from fighting over Redis/Mongo pools.
    fileParallelism: true,
    pool: "forks",
  },
});
