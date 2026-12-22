/**
 * Repository posture: secrets kept out of git/docker context, CI actions pinned,
 * lockfile hygiene. Offline; reads files under the repo root only.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { lockfileChecks } from "./lockfile";
import { result, type CheckResult } from "./report";

function read(root: string, rel: string): string | null {
  const p = join(root, rel);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
}

function ignoreCovers(text: string, pattern: string): boolean {
  return text.split(/\r?\n/).some((l) => l.trim() === pattern);
}

/** Files tracked by git, or null when git/the repo is unavailable. */
function gitTracked(root: string): string[] | null {
  try {
    const out = execFileSync("git", ["ls-files", "-z"], { cwd: root, stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 }).toString("utf8");
    return out.split("\0").filter(Boolean);
  } catch {
    return null;
  }
}

/** `uses:` references that are not pinned to a 40-hex commit SHA (local `./` actions and docker:// digests excepted). */
export function unpinnedActionRefs(workflowText: string): string[] {
  const out: string[] = [];
  for (const m of workflowText.matchAll(/^\s*-?\s*uses:\s*["']?([^\s"'#]+)/gm)) {
    const ref = m[1] ?? "";
    if (ref.startsWith("./")) continue;
    if (ref.startsWith("docker://")) {
      if (!/@sha256:[0-9a-f]{64}$/.test(ref)) out.push(ref);
      continue;
    }
    if (!/@[0-9a-f]{40}$/.test(ref)) out.push(ref);
  }
  return out;
}

const SECRET_EXAMPLE_KEYS = /^(SESSION_SECRET|SCORE_SIGNING_SECRET|ANON_ID_SALT|CRON_SECRET|DATA_ENCRYPTION_KEYS|S3_SECRET_ACCESS_KEY|S3_ACCESS_KEY_ID|RESEND_API_KEY|REDIS_PASSWORD|MONGODB_TLS_CERT_KEY_PEM|ATLAS_PRIVATE_KEY)=(.+)$/;

export function repoChecks(root: string): CheckResult[] {
  const out: CheckResult[] = [];

  const gi = read(root, ".gitignore") ?? "";
  const missingGi = [".env", ".env.local", ".env.*.local"].filter((p) => !ignoreCovers(gi, p));
  out.push(missingGi.length === 0 ? result("repo", "gitignore.env", ".env files git-ignored", "pass") : result("repo", "gitignore.env", ".env files git-ignored", "fail", `.gitignore lacks: ${missingGi.join(", ")}`));

  const di = read(root, ".dockerignore");
  if (di === null) out.push(result("repo", "dockerignore", "Docker build context excludes secrets", "fail", ".dockerignore missing"));
  else {
    const missing = [".env*", ".git", "node_modules"].filter((p) => !ignoreCovers(di, p));
    out.push(missing.length === 0 ? result("repo", "dockerignore", "Docker build context excludes secrets", "pass") : result("repo", "dockerignore", "Docker build context excludes secrets", "fail", `.dockerignore lacks: ${missing.join(", ")}`));
  }

  const tracked = gitTracked(root);
  if (tracked === null) out.push(result("repo", "git.env_tracked", "No env/key files tracked by git", "skip", "git unavailable or not a repository"));
  else {
    const bad = tracked.filter((f) => /(^|\/)\.env(\..+)?$/.test(f) && !f.endsWith(".env.example")).concat(tracked.filter((f) => /\.(pem|key|p12|pfx)$/.test(f) || /(^|\/)id_(rsa|ed25519)$/.test(f)));
    out.push(bad.length === 0 ? result("repo", "git.env_tracked", "No env/key files tracked by git", "pass", `${tracked.length} tracked files`) : result("repo", "git.env_tracked", "No env/key files tracked by git", "fail", bad.join(", ")));
  }

  const example = read(root, ".env.example");
  if (example !== null) {
    const filled = example.split(/\r?\n/).map((l) => SECRET_EXAMPLE_KEYS.exec(l.trim())).filter((m): m is RegExpExecArray => m !== null).map((m) => m[1] ?? "");
    out.push(filled.length === 0 ? result("repo", "env_example", ".env.example holds no secret values", "pass") : result("repo", "env_example", ".env.example holds no secret values", "fail", `values present for: ${filled.join(", ")}`));
  }

  const wfDir = join(root, ".github", "workflows");
  if (!existsSync(wfDir)) out.push(result("repo", "actions.pinned", "GitHub Actions pinned by commit SHA", "skip", "no workflows"));
  else {
    const unpinned: string[] = [];
    let triggersPrt = false;
    for (const f of readdirSync(wfDir).filter((n) => /\.ya?ml$/.test(n))) {
      const text = readFileSync(join(wfDir, f), "utf8");
      for (const r of unpinnedActionRefs(text)) unpinned.push(`${f}: ${r}`);
      if (/^\s*pull_request_target\s*:/m.test(text)) triggersPrt = true;
    }
    const actionsDir = join(root, ".github", "actions");
    if (existsSync(actionsDir)) {
      for (const d of readdirSync(actionsDir)) {
        const t = read(actionsDir, join(d, "action.yml"));
        if (t) for (const r of unpinnedActionRefs(t)) unpinned.push(`actions/${d}: ${r}`);
      }
    }
    out.push(unpinned.length === 0 ? result("repo", "actions.pinned", "GitHub Actions pinned by commit SHA", "pass") : result("repo", "actions.pinned", "GitHub Actions pinned by commit SHA", "fail", unpinned.join(", ")));
    out.push(triggersPrt ? result("repo", "actions.prt", "No pull_request_target workflows", "fail", "pull_request_target runs untrusted code with secrets") : result("repo", "actions.prt", "No pull_request_target workflows", "pass"));
  }

  const dockerfile = read(root, "Dockerfile");
  if (dockerfile !== null) {
    const froms = [...dockerfile.matchAll(/^FROM\s+(\S+)/gim)].map((m) => m[1] ?? "").filter((img) => !/^[a-z0-9_-]+$/i.test(img)); // skip stage aliases
    const unpinned = froms.filter((img) => !img.includes("@sha256:"));
    out.push(
      unpinned.length === 0
        ? result("repo", "docker.digest", "Base images pinned by digest", "pass")
        : result("repo", "docker.digest", "Base images pinned by digest", "warn", `tag-only: ${unpinned.join(", ")} (Renovate pinDigests opens the pinning PR)`),
    );
    out.push(/^USER\s+(?!root\b|0\b)\S+/m.test(dockerfile) ? result("repo", "docker.nonroot", "Runtime image runs as non-root", "pass") : result("repo", "docker.nonroot", "Runtime image runs as non-root", "fail", "no non-root USER in Dockerfile"));
  }

  out.push(...lockfileChecks(read(root, "pnpm-lock.yaml"), read(root, ".npmrc")));
  return out;
}
