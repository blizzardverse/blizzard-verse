import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Bundles the TEST-ONLY host fixture (real src/lib/monetization modules) for the browser. */
export default async function globalSetup() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(here, "../..");
  // esbuild ships with tsx (devDependency); no new dependency is added.
  const req = createRequire(createRequire(import.meta.url).resolve("tsx"));
  const esbuild = req("esbuild") as { build(o: Record<string, unknown>): Promise<unknown> };
  await esbuild.build({
    entryPoints: [path.join(here, "fixture/host-entry.ts")],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2020",
    outfile: path.join(root, "test-results/monetization/host.js"),
    alias: { "@": path.join(root, "src") },
    define: { "process.env.NODE_ENV": '"test"' },
    logLevel: "warning",
  });
}
