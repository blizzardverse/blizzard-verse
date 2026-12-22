/**
 * Security posture check (CSPM-lite).
 *
 *   pnpm security:posture                                # offline: env + repo + lockfile rules
 *   pnpm security:posture --target production            # evaluate the loaded env as production
 *   pnpm security:posture --url https://site.example     # + live headers/cookies/CORS/exposed files
 *   pnpm security:posture --remote                       # + Atlas Admin API (ATLAS_*) + anonymous bucket listing
 *   pnpm security:posture --checks headers,atlas --json  # select categories, machine-readable output
 *
 * Exit code: 0 = no failures, 1 = at least one failure (or a warning with --fail-on warn), 2 = usage error.
 * No network access unless --url / --remote / --atlas / --storage is given.
 */
import "../lib/env";
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { atlasChecks } from "./lib/atlas";
import { envChecks } from "./lib/env-checks";
import { liveChecks } from "./lib/headers";
import { lockfileChecks } from "./lib/lockfile";
import { renderMarkdown, renderTable, result, summarize, type Category, type CheckResult, type Target } from "./lib/report";
import { repoChecks } from "./lib/repo-checks";
import { storageChecks } from "./lib/storage";

const ALL: Category[] = ["env", "repo", "lockfile", "headers", "atlas", "storage"];

function usage(msg: string): never {
  console.error(`${msg}\nUsage: pnpm security:posture [--target development|staging|production] [--url URL] [--game-url URL] [--remote|--atlas|--storage] [--checks ${ALL.join(",")}] [--json] [--markdown FILE] [--fail-on fail|warn] [--timeout MS]`);
  process.exit(2);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      target: { type: "string" },
      url: { type: "string" },
      "game-url": { type: "string" },
      remote: { type: "boolean", default: false },
      atlas: { type: "boolean", default: false },
      storage: { type: "boolean", default: false },
      checks: { type: "string" },
      json: { type: "boolean", default: false },
      markdown: { type: "string" },
      "fail-on": { type: "string", default: "fail" },
      timeout: { type: "string", default: "10000" },
    },
    strict: true,
    allowPositionals: false,
  });

  const appEnv = process.env.APP_ENV;
  const target = (values.target ?? (appEnv === "production" || appEnv === "staging" ? appEnv : "development")) as Target;
  if (!["development", "staging", "production"].includes(target)) usage(`invalid --target ${target}`);
  if (values["fail-on"] !== "fail" && values["fail-on"] !== "warn") usage("--fail-on must be fail or warn");
  const timeoutMs = Number(values.timeout);
  if (!Number.isFinite(timeoutMs) || timeoutMs < 500) usage("--timeout must be >= 500");
  for (const [flag, v] of [["--url", values.url], ["--game-url", values["game-url"]]] as const) {
    if (v !== undefined) {
      try {
        const u = new URL(v);
        if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
      } catch {
        usage(`${flag} must be an http(s) URL`);
      }
    }
  }

  let selected: Category[];
  if (values.checks) {
    selected = values.checks.split(",").map((s) => s.trim()) as Category[];
    for (const c of selected) if (!ALL.includes(c)) usage(`unknown check category ${c}`);
  } else {
    selected = ["env", "repo"];
    if (values.url) selected.push("headers");
    if (values.remote || values.atlas) selected.push("atlas");
    if (values.remote || values.storage) selected.push("storage");
  }

  const results: CheckResult[] = [];
  const root = process.cwd();
  if (selected.includes("env")) results.push(...envChecks(process.env, target));
  if (selected.includes("repo")) results.push(...repoChecks(root));
  else if (selected.includes("lockfile")) {
    const { existsSync, readFileSync } = await import("node:fs");
    const read = (p: string) => (existsSync(p) ? readFileSync(p, "utf8") : null);
    results.push(...lockfileChecks(read("pnpm-lock.yaml"), read(".npmrc")));
  }
  if (selected.includes("headers")) {
    if (!values.url) results.push(result("headers", "target", "Live header checks", "skip", "pass --url"));
    else results.push(...(await liveChecks(values.url, { timeoutMs, gameUrl: values["game-url"] })));
  }
  if (selected.includes("atlas")) {
    const { ATLAS_PUBLIC_KEY: publicKey, ATLAS_PRIVATE_KEY: privateKey, ATLAS_PROJECT_ID: projectId } = process.env;
    if (!publicKey || !privateKey || !projectId) results.push(result("atlas", "credentials", "Atlas Admin API checks", "skip", "set ATLAS_PUBLIC_KEY, ATLAS_PRIVATE_KEY, ATLAS_PROJECT_ID (Project Read Only key)"));
    else results.push(...(await atlasChecks({ publicKey, privateKey, projectId }, timeoutMs)));
  }
  if (selected.includes("storage")) results.push(...(await storageChecks(process.env, timeoutMs)));

  if (values.markdown) writeFileSync(values.markdown, `## Security posture (${target})\n\n${renderMarkdown(results)}\n`);
  if (values.json) console.log(JSON.stringify({ target, generatedAt: new Date().toISOString(), summary: summarize(results), results }, null, 2));
  else {
    console.log(`Security posture: target=${target}, checks=${selected.join(",")}\n`);
    console.log(renderTable(results));
  }
  const s = summarize(results);
  if (s.fail > 0 || (values["fail-on"] === "warn" && s.warn > 0)) process.exitCode = 1;
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
