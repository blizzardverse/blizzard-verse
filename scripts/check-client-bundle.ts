/**
 * Client bundle hygiene check — run AFTER `next build`:
 *
 *   pnpm exec tsx scripts/check-client-bundle.ts [--dir .next/static] [--env .env.local --env .env]
 *
 * Fails (exit 1) when anything shipped to browsers under .next/static:
 *   (a) contains the value of a server-only env var (SESSION_SECRET, MONGODB_URI, S3 keys…)
 *       read from .env.local/.env and the process environment,
 *   (b) is a source map (*.map) or carries a sourceMappingURL comment,
 *   (c) contains secret-shaped strings: mongodb(+srv):// URIs, PEM private keys, AWS access key ids.
 * Exit 2 when the build output is missing.
 */
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";

/** Env names that must never reach the client. Any non-NEXT_PUBLIC_ name matching SECRETISH is added too. */
export const SERVER_ONLY_ENV = [
  "SESSION_SECRET",
  "SCORE_SIGNING_SECRET",
  "ANON_ID_SALT",
  "CRON_SECRET",
  "MONGODB_URI",
  "REDIS_URL",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "STORAGE_ACCESS_KEY_ID",
  "STORAGE_SECRET_ACCESS_KEY",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "RESEND_API_KEY",
  "DATA_ENCRYPTION_KEYS",
  "IP_HASH_SALT",
  "SENTRY_AUTH_TOKEN",
  "ATLAS_ADMIN_PRIVATE_KEY",
  "CLAMAV_URL",
];
const SECRETISH = /(SECRET|PASSWORD|PASSWD|TOKEN|PRIVATE|SALT|_KEY$|_KEYS$|API_KEY|_URI$|_DSN_AUTH|CREDENTIAL)/i;
/** Values that are too short or too common to be meaningful matches. */
const MIN_VALUE_LENGTH = 8;
const BORING_VALUES = new Set(["true", "false", "development", "production", "localhost", "changeme", "memory", "redis"]);

export const SECRET_PATTERNS: ReadonlyArray<{ name: string; re: RegExp }> = [
  { name: "MongoDB connection string", re: /mongodb(?:\+srv)?:\/\/[^\s"'`]+/i },
  { name: "PEM private key", re: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/ },
  { name: "AWS access key id", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: "Redis URL with password", re: /rediss?:\/\/[^\s"'`/:]*:[^\s"'`@]+@/i },
];
const SOURCE_MAP_COMMENT = /[#@]\s*sourceMappingURL\s*=/;

export function parseDotenv(text: string): Record<string, string> {
  const out: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = (m[2] ?? "").trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, "");
    out[m[1] as string] = v;
  }
  return out;
}

export function isServerOnlyName(name: string): boolean {
  if (name.startsWith("NEXT_PUBLIC_")) return false;
  return SERVER_ONLY_ENV.includes(name) || SECRETISH.test(name);
}

/** Secret values to search for: each value, plus its parts for comma-separated key lists. */
export function secretNeedles(env: Record<string, string | undefined>): Array<{ name: string; value: string }> {
  const out: Array<{ name: string; value: string }> = [];
  const seen = new Set<string>();
  for (const [name, value] of Object.entries(env)) {
    if (!value || !isServerOnlyName(name)) continue;
    const parts = [value, ...value.split(/[,;\s]+/), ...value.split(/[,;\s]+/).map((p) => p.replace(/^[^:]{1,32}:/, ""))];
    for (const p of parts) {
      const v = p.trim();
      if (v.length < MIN_VALUE_LENGTH || BORING_VALUES.has(v.toLowerCase()) || seen.has(v)) continue;
      seen.add(v);
      out.push({ name, value: v });
    }
  }
  return out;
}

export interface Finding {
  file: string;
  kind: "env-value" | "source-map" | "secret-pattern";
  detail: string;
}

export function scanText(file: string, text: string, needles: ReadonlyArray<{ name: string; value: string }>): Finding[] {
  const findings: Finding[] = [];
  for (const n of needles) if (text.includes(n.value)) findings.push({ file, kind: "env-value", detail: `value of ${n.name}` });
  if (SOURCE_MAP_COMMENT.test(text)) findings.push({ file, kind: "source-map", detail: "sourceMappingURL comment" });
  for (const p of SECRET_PATTERNS) if (p.re.test(text)) findings.push({ file, kind: "secret-pattern", detail: p.name });
  return findings;
}

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (st.isFile()) yield p;
  }
}

const TEXT_EXT = new Set([".js", ".mjs", ".cjs", ".css", ".json", ".html", ".txt", ".map", ".svg", ".webmanifest", ".rsc"]);

export function scanDir(dir: string, needles: ReadonlyArray<{ name: string; value: string }>): Finding[] {
  const findings: Finding[] = [];
  for (const file of walk(dir)) {
    const rel = path.relative(process.cwd(), file);
    const ext = path.extname(file).toLowerCase();
    if (ext === ".map") findings.push({ file: rel, kind: "source-map", detail: "source map file shipped to the browser" });
    if (!TEXT_EXT.has(ext) && statSync(file).size > 2 * 1024 * 1024) continue; // skip large binaries (fonts/images)
    const text = readFileSync(file, "latin1");
    findings.push(...scanText(rel, text, needles));
  }
  return findings;
}

function main(argv: string[]): number {
  let dir = ".next/static";
  const envFiles: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dir") dir = argv[++i] ?? dir;
    else if (argv[i] === "--env") envFiles.push(argv[++i] ?? "");
  }
  if (!envFiles.length) envFiles.push(".env.local", ".env", ".env.production", ".env.production.local");
  if (!existsSync(dir)) {
    console.error(`check-client-bundle: ${dir} not found. Run \`next build\` first.`);
    return 2;
  }
  const env: Record<string, string | undefined> = {};
  for (const f of envFiles) if (f && existsSync(f)) Object.assign(env, parseDotenv(readFileSync(f, "utf8")));
  for (const [k, v] of Object.entries(process.env)) if (isServerOnlyName(k) && v) env[k] = v;
  const needles = secretNeedles(env);
  const findings = scanDir(dir, needles);
  if (!findings.length) {
    console.log(`check-client-bundle: OK — ${dir} clean (${needles.length} secret values checked, no source maps, no secret patterns).`);
    return 0;
  }
  console.error(`check-client-bundle: ${findings.length} problem(s) in ${dir}:`);
  // Never print secret values, only which variable matched.
  for (const f of findings) console.error(`  [${f.kind}] ${f.file}: ${f.detail}`);
  return 1;
}

const invokedDirectly = process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (invokedDirectly) process.exit(main(process.argv.slice(2)));
