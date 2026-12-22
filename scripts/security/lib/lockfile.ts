/**
 * pnpm lockfile (v9) hygiene. lockfile-lint does not support pnpm, so this is a small
 * purpose-built equivalent: every package must resolve from the allowed registry with an
 * integrity hash; no git/tarball/file/link resolutions from elsewhere.
 * Line-based on purpose (no YAML dependency); pnpm writes resolutions as one-line flow maps.
 */
import { result, type CheckResult } from "./report";

export const DEFAULT_ALLOWED_REGISTRIES = ["https://registry.npmjs.org/"];

export interface LockfileFinding {
  line: number;
  package: string;
  problem: string;
}

export function lintPnpmLockfile(text: string, allowedRegistries: readonly string[] = DEFAULT_ALLOWED_REGISTRIES): { packages: number; findings: LockfileFinding[] } {
  const findings: LockfileFinding[] = [];
  const lines = text.split(/\r?\n/);
  let section = "";
  let current = "";
  let packages = 0;
  let sawVersion = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (i < 5 && /^lockfileVersion:/.test(line)) {
      sawVersion = true;
      const v = /'?([\d.]+)'?/.exec(line.split(":")[1] ?? "")?.[1] ?? "";
      if (!v.startsWith("9")) findings.push({ line: i + 1, package: "-", problem: `unexpected lockfileVersion ${v} (checker targets pnpm v9 format)` });
    }
    const top = /^([a-zA-Z]+):\s*$/.exec(line);
    if (top) {
      section = top[1] ?? "";
      continue;
    }
    if (section === "packages") {
      const key = /^ {2}(\S.*):\s*$/.exec(line);
      if (key) {
        current = (key[1] ?? "").replace(/^'|'$/g, "");
        packages++;
        continue;
      }
      const res = /^ {4}resolution:\s*\{(.*)\}\s*$/.exec(line);
      if (res) {
        const body = res[1] ?? "";
        const tarball = /tarball:\s*([^,}\s]+)/.exec(body)?.[1];
        if (/type:\s*git/.test(body) || /repo:/.test(body)) findings.push({ line: i + 1, package: current, problem: "git dependency (unpinned source, bypasses registry integrity)" });
        else if (/directory:/.test(body)) findings.push({ line: i + 1, package: current, problem: "local directory dependency" });
        else if (tarball) {
          if (!allowedRegistries.some((r) => tarball.startsWith(r))) findings.push({ line: i + 1, package: current, problem: `tarball from non-allowed host: ${tarball}` });
          if (!/integrity:/.test(body)) findings.push({ line: i + 1, package: current, problem: "tarball without integrity hash" });
        } else if (!/integrity:\s*sha512-/.test(body)) findings.push({ line: i + 1, package: current, problem: "missing sha512 integrity" });
      }
    }
    // Direct specifiers pointing outside the registry (importers section).
    const spec = /^\s+specifier:\s*(.+)$/.exec(line);
    if (spec) {
      const s = (spec[1] ?? "").replace(/^'|'$/g, "");
      if (/^(git\+|git:|github:|https?:|file:|link:)/.test(s)) findings.push({ line: i + 1, package: "importer", problem: `non-registry specifier ${s}` });
    }
  }
  if (!sawVersion) findings.push({ line: 1, package: "-", problem: "not a pnpm lockfile (no lockfileVersion)" });
  return { packages, findings };
}

/** `.npmrc` must not redirect the registry or disable strict SSL. */
export function lintNpmrc(text: string, allowedRegistries: readonly string[] = DEFAULT_ALLOWED_REGISTRIES): string[] {
  const issues: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const [k = "", ...rest] = line.split("=");
    const key = k.trim();
    const value = rest.join("=").trim();
    if (/(^|:)registry$/.test(key) && !allowedRegistries.some((r) => value.replace(/\/?$/, "/") === r)) issues.push(`${key} points to ${value}`);
    if (key === "strict-ssl" && value === "false") issues.push("strict-ssl=false");
    if (/_auth|_authToken|_password/.test(key) && !value.startsWith("${")) issues.push(`${key} contains a literal credential (use \${ENV_VAR})`);
  }
  return issues;
}

export function lockfileChecks(lockText: string | null, npmrcText: string | null): CheckResult[] {
  const out: CheckResult[] = [];
  if (lockText === null) return [result("lockfile", "present", "pnpm-lock.yaml committed", "fail", "pnpm-lock.yaml not found")];
  const { packages, findings } = lintPnpmLockfile(lockText);
  out.push(
    findings.length === 0
      ? result("lockfile", "registry", "All packages from registry.npmjs.org with integrity", "pass", `${packages} packages checked`)
      : result("lockfile", "registry", "All packages from registry.npmjs.org with integrity", "fail", findings.slice(0, 5).map((f) => `L${f.line} ${f.package}: ${f.problem}`).join("; ") + (findings.length > 5 ? ` (+${findings.length - 5} more)` : "")),
  );
  if (npmrcText !== null) {
    const issues = lintNpmrc(npmrcText);
    out.push(issues.length === 0 ? result("lockfile", "npmrc", ".npmrc safe", "pass") : result("lockfile", "npmrc", ".npmrc safe", "fail", issues.join("; ")));
  }
  return out;
}
