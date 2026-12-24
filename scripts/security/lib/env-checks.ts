/**
 * Configuration posture rules (CSPM-lite, offline). Reuses the pure helpers that
 * stream C exports from src/config/env.ts so the CLI and the runtime agree.
 * Never echoes secret values: details only name variables.
 */
import { mongoUriHasPassword, mongoUriTlsIssues, parseEnv, parseHostList, parseKeyring, secretQualityIssues } from "../../../src/config/env";
import { registrableDomain } from "./domains";
import { prodRule, result, type CheckResult, type Target } from "./report";

export type EnvRecord = Record<string, string | undefined>;

const SECRET_KEYS = ["SESSION_SECRET", "SCORE_SIGNING_SECRET", "ANON_ID_SALT", "CRON_SECRET"] as const;

function urlOf(v: string | undefined): URL | null {
  if (!v) return null;
  try {
    return new URL(v);
  } catch {
    return null;
  }
}

function set(v: string | undefined): v is string {
  return typeof v === "string" && v.trim() !== "";
}

/** Raw key material of every configured credential, for the "no shared secrets" rule. */
function credentialValues(env: EnvRecord): { name: string; value: string }[] {
  const out: { name: string; value: string }[] = [];
  for (const k of SECRET_KEYS) if (set(env[k])) out.push({ name: k, value: env[k] });
  for (const k of ["S3_SECRET_ACCESS_KEY", "REDIS_PASSWORD", "RESEND_API_KEY"] as const) if (set(env[k])) out.push({ name: k, value: env[k] });
  if (set(env.DATA_ENCRYPTION_KEYS)) {
    try {
      for (const e of parseKeyring(env.DATA_ENCRYPTION_KEYS)) out.push({ name: `DATA_ENCRYPTION_KEYS[${e.kid}]`, value: e.key.toString("base64") });
    } catch {
      /* reported by env.keyring */
    }
  }
  const redis = urlOf(env.REDIS_URL);
  if (redis?.password) out.push({ name: "REDIS_URL(password)", value: decodeURIComponent(redis.password) });
  return out;
}

export function envChecks(env: EnvRecord, target: Target): CheckResult[] {
  const out: CheckResult[] = [];
  const deployed = target !== "development";

  // 1. Whole-schema validation exactly as the app would run in the target.
  const simulated: EnvRecord = { ...env, NODE_ENV: deployed ? "production" : (env.NODE_ENV ?? "development"), APP_ENV: deployed ? target : (env.APP_ENV ?? "development") };
  const parsed = parseEnv(simulated);
  if (parsed.ok) out.push(result("env", "schema", `Env schema valid (${target})`, "pass"));
  else {
    const names = [...new Set(parsed.issues.map((i) => i.split(":")[0] ?? i))].join(", ");
    out.push(result("env", "schema", `Env schema valid (${target})`, deployed ? "fail" : "warn", `${parsed.issues.length} issue(s): ${names}`));
  }
  // Also show what production would say when running a development check.
  if (!deployed) {
    const asProd = parseEnv({ ...env, NODE_ENV: "production", APP_ENV: "production" });
    out.push(
      asProd.ok
        ? result("env", "schema.production", "Env would validate in production", "pass")
        : result("env", "schema.production", "Env would validate in production", "warn", `${asProd.issues.length} issue(s) under production rules (expected for a dev .env)`),
    );
  }

  // 2. Transport: every public URL https.
  const httpUrls = ["APP_URL", "GAME_ORIGIN", "MEDIA_PUBLIC_URL", "S3_ENDPOINT", "ALERT_WEBHOOK_URL"].filter((k) => {
    const u = urlOf(env[k]);
    return u !== null && u.protocol !== "https:";
  });
  out.push(prodRule(target, "env", "transport.https", "Public/service URLs use https", httpUrls.length === 0, `not https: ${httpUrls.join(", ")}`));

  // 3. Game isolation: different registrable domain.
  const app = urlOf(env.APP_URL);
  const game = urlOf(env.GAME_ORIGIN);
  if (env.STORAGE_DRIVER === "none") out.push(result("env", "isolation.game_origin", "GAME_ORIGIN on a separate site", "pass", "no uploads (STORAGE_DRIVER=none)"));
  else if (!app || !game) out.push(result("env", "isolation.game_origin", "GAME_ORIGIN on a separate site", "fail", "APP_URL or GAME_ORIGIN missing/invalid"));
  else if (app.origin === game.origin) out.push(result("env", "isolation.game_origin", "GAME_ORIGIN on a separate site", "fail", "GAME_ORIGIN has the same origin as APP_URL: games could read admin cookies/DOM"));
  else {
    const a = registrableDomain(app.hostname);
    const g = registrableDomain(game.hostname);
    out.push(prodRule(target, "env", "isolation.game_origin", "GAME_ORIGIN on a separate site", a !== g, `GAME_ORIGIN (${g}) shares the registrable domain of APP_URL: same-site, so SameSite cookies are sent to games`, `${g} ≠ ${a}`));
  }

  // 4. Secrets quality + distinctness.
  const weak: string[] = [];
  for (const k of SECRET_KEYS) {
    const v = env[k];
    if (!set(v)) weak.push(`${k} (missing)`);
    else if (secretQualityIssues(v).length > 0) weak.push(`${k} (${secretQualityIssues(v).join("; ")})`);
  }
  out.push(prodRule(target, "env", "secrets.quality", "App secrets are long and random", weak.length === 0, weak.join(", ")));

  const creds = credentialValues(env);
  const dupes: string[] = [];
  for (let i = 0; i < creds.length; i++) {
    for (let j = i + 1; j < creds.length; j++) {
      const a = creds[i];
      const b = creds[j];
      if (a && b && a.value === b.value) dupes.push(`${a.name}=${b.name}`);
    }
  }
  out.push(dupes.length === 0 ? result("env", "secrets.distinct", "No credential is reused", "pass", `${creds.length} credential(s) compared`) : result("env", "secrets.distinct", "No credential is reused", "fail", `shared values: ${dupes.join(", ")}`));

  let keyringOk = false;
  let keyringDetail = "DATA_ENCRYPTION_KEYS not set";
  if (set(env.DATA_ENCRYPTION_KEYS)) {
    try {
      const ring = parseKeyring(env.DATA_ENCRYPTION_KEYS);
      keyringOk = true;
      keyringDetail = `${ring.length} key(s), active kid ${ring[0]?.kid ?? "?"}`;
    } catch (err) {
      keyringDetail = err instanceof Error ? err.message : "invalid keyring";
    }
  }
  out.push(prodRule(target, "env", "secrets.keyring", "Data-encryption keyring configured", keyringOk, keyringDetail, keyringDetail));

  // 5. Redis: TLS + ACL auth.
  const redis = urlOf(env.REDIS_URL);
  if (!set(env.REDIS_URL)) {
    out.push(prodRule(target, "env", "redis.tls", "Redis uses TLS (rediss://)", false, "REDIS_URL not set"));
  } else {
    out.push(prodRule(target, "env", "redis.tls", "Redis uses TLS (rediss://)", redis?.protocol === "rediss:", "REDIS_URL is not rediss://"));
    const user = set(env.REDIS_USERNAME) ? env.REDIS_USERNAME : redis?.username ?? "";
    const pass = set(env.REDIS_PASSWORD) || Boolean(redis?.password);
    if (!pass) out.push(prodRule(target, "env", "redis.auth", "Redis requires authentication", false, "no password/ACL credentials"));
    else if (!user || user === "default") out.push(result("env", "redis.auth", "Redis requires authentication", "warn", "uses the `default` user; create a dedicated ACL user (see docs/security/ZERO-TRUST.md)"));
    else out.push(result("env", "redis.auth", "Redis requires authentication", "pass", "dedicated ACL user"));
  }

  // 6. MongoDB: TLS + auth mechanism.
  for (const key of ["MONGODB_URI", "MONGODB_ADMIN_URI"] as const) {
    const v = env[key];
    if (!set(v)) {
      if (key === "MONGODB_URI") out.push(result("env", "mongo.tls", "MongoDB uses TLS", "fail", "MONGODB_URI not set"));
      continue;
    }
    const issues = mongoUriTlsIssues(v);
    out.push(prodRule(target, "env", key === "MONGODB_URI" ? "mongo.tls" : "mongo_admin.tls", `${key} uses TLS`, issues.length === 0, issues.join("; ")));
  }
  const mech = env.MONGODB_AUTH_MECHANISM ?? "SCRAM";
  if (set(env.MONGODB_URI)) {
    if (mech !== "SCRAM") {
      out.push(result("env", "mongo.auth", "MongoDB auth without static password", mongoUriHasPassword(env.MONGODB_URI) ? "fail" : "pass", `mechanism ${mech}${mongoUriHasPassword(env.MONGODB_URI) ? " but URI still contains a password" : ""}`));
    } else if (mongoUriHasPassword(env.MONGODB_URI)) {
      out.push(result("env", "mongo.auth", "MongoDB auth without static password", deployed ? "warn" : "pass", deployed ? "SCRAM password in MONGODB_URI; prefer X509, AWS_IAM or OIDC (infra/terraform/atlas)" : "SCRAM (acceptable for local development)"));
    } else {
      out.push(prodRule(target, "env", "mongo.auth", "MongoDB auth without static password", false, "no credentials at all in MONGODB_URI (unauthenticated database)"));
    }
  }

  // 7. Platform controls that only make sense deployed.
  out.push(prodRule(target, "env", "ratelimit.redis", "Shared (Redis) rate limiting", (env.RATE_LIMIT_DRIVER ?? "redis") === "redis", "RATE_LIMIT_DRIVER=memory: per-instance counters, brute force not bounded"));
  const hops = Number(env.TRUSTED_PROXY_HOPS ?? "0");
  out.push(prodRule(target, "env", "proxy.hops", "Client IP derivation configured", hops >= 1, "TRUSTED_PROXY_HOPS=0: all clients share one rate-limit bucket"));
  out.push(prodRule(target, "env", "storage.s3", "Durable object storage (S3/R2), or no uploads", env.STORAGE_DRIVER === "s3" || env.STORAGE_DRIVER === "none", "STORAGE_DRIVER is neither s3 nor none"));
  out.push(prodRule(target, "env", "email.provider", "Password-reset email provider", env.EMAIL_PROVIDER === "resend", `EMAIL_PROVIDER=${env.EMAIL_PROVIDER ?? "console"}`));
  out.push(
    prodRule(
      target,
      "env",
      "monitoring",
      "Security alerting configured",
      set(env.ALERT_WEBHOOK_URL) || set(env.SECURITY_ALERT_EMAIL),
      "neither ALERT_WEBHOOK_URL nor SECURITY_ALERT_EMAIL is set: detections would not page anyone",
    ),
  );
  if (deployed) {
    if (set(env.BOOTSTRAP_ADMIN_EMAIL) || set(env.BOOTSTRAP_ADMIN_NAME)) out.push(result("env", "bootstrap.leftover", "No leftover bootstrap variables", "warn", "BOOTSTRAP_ADMIN_* set; remove after the one-time bootstrap"));
    if (env.LOG_LEVEL === "debug") out.push(result("env", "logging.level", "Log level not debug", "warn", "LOG_LEVEL=debug in a deployed environment"));
    if (set(env.SECURE_COOKIES) && !["true", "1"].includes(env.SECURE_COOKIES)) out.push(result("env", "cookies.secure", "Secure cookies not disabled", "fail", "SECURE_COOKIES explicitly false"));
  }

  // 8. Egress allowlist sanity.
  const broad = parseHostList(env.EGRESS_ALLOWLIST).filter((h) => h === "*" || /^\*\.[a-z0-9-]+$/i.test(h));
  out.push(broad.length === 0 ? result("env", "egress.allowlist", "Egress allowlist is specific", "pass", `${parseHostList(env.EGRESS_ALLOWLIST).length} extra host(s)`) : result("env", "egress.allowlist", "Egress allowlist is specific", "fail", `too broad: ${broad.join(", ")}`));

  return out;
}
