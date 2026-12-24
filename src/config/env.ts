import "server-only";
import { z } from "zod";
import { monetizationEnvIssues } from "@/config/monetization";

/**
 * Server environment, validated once at first use. Invalid configuration
 * throws at startup (see src/instrumentation.ts) instead of failing later.
 * Never import this module from client components.
 *
 * Production rules (NODE_ENV=production and APP_ENV!=test) additionally enforce:
 *  - TLS everywhere: https public URLs/S3 endpoint/webhooks, rediss:// for Redis,
 *    TLS for MongoDB (mongodb+srv:// or tls=true) and no "allow invalid certs" flags;
 *  - secrets hygiene: SESSION_SECRET / SCORE_SIGNING_SECRET / ANON_ID_SALT / CRON_SECRET
 *    are pairwise distinct, look random (entropy heuristic) and are not placeholders;
 *  - a dedicated data-encryption keyring (DATA_ENCRYPTION_KEYS).
 * The pure helpers below are exported for unit tests.
 */
const bool = z
  .enum(["true", "false", "1", "0"])
  .optional()
  .transform((v) => v === "true" || v === "1");

/** Empty strings in .env files mean "unset". */
const optionalString = z.preprocess((v) => (v === "" ? undefined : v), z.string().optional());
const optionalUrl = z.preprocess((v) => (v === "" ? undefined : v), z.url().optional());

/** Stands in for the two upload addresses while uploads are switched off. Names ending in `.invalid` never lead anywhere. */
export const NO_UPLOADS = "https://uploads.invalid";
const uploadUrl = z.preprocess((v) => (v === "" ? undefined : v), z.url().default(NO_UPLOADS));

export const MONGODB_AUTH_MECHANISMS = ["SCRAM", "X509", "AWS_IAM", "OIDC"] as const;
export type MongoAuthMechanism = (typeof MONGODB_AUTH_MECHANISMS)[number];

/* ------------------------------ pure helpers ------------------------------ */

/** Shannon entropy of the string in bits (per-character distribution × length). */
export function estimateEntropyBits(value: string): number {
  if (!value) return 0;
  const counts = new Map<string, number>();
  for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let perChar = 0;
  const len = [...value].length;
  for (const n of counts.values()) {
    const p = n / len;
    perChar -= p * Math.log2(p);
  }
  return perChar * len;
}

const PLACEHOLDER = /change[-_ ]?me|changeit|placeholder|example|your[-_ ]|replace[-_ ]?(me|this)|dummy|sample|todo|fixme|insert|^(secret|password|test|dev|default)/i;

/** Problems with a production secret value, or [] when it looks fine. */
export function secretQualityIssues(value: string, minLength = 32): string[] {
  const issues: string[] = [];
  if (value.length < minLength) issues.push(`must be at least ${minLength} characters`);
  if (PLACEHOLDER.test(value)) issues.push("looks like a placeholder value");
  if (/(.)\1{5,}/.test(value)) issues.push("contains long runs of a repeated character");
  if (new Set(value).size < 12 || estimateEntropyBits(value) < 128) {
    issues.push("has too little entropy (generate with `openssl rand -base64 48`)");
  }
  return issues;
}

export interface KeyringEntry {
  kid: string;
  key: Buffer;
}

/** Parses `kid:base64key[,kid:base64key...]`; throws with a message on invalid input. First entry = active key. */
export function parseKeyring(raw: string): KeyringEntry[] {
  const out: KeyringEntry[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(",").map((p) => p.trim()).filter(Boolean)) {
    const idx = part.indexOf(":");
    if (idx < 1) throw new Error("each entry must be kid:base64key");
    const kid = part.slice(0, idx);
    const b64 = part.slice(idx + 1);
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(kid)) throw new Error(`invalid key id "${kid}" (use [A-Za-z0-9_-], max 32)`);
    if (seen.has(kid)) throw new Error(`duplicate key id "${kid}"`);
    if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(b64)) throw new Error(`key "${kid}" is not base64`);
    const key = Buffer.from(b64.replace(/-/g, "+").replace(/_/g, "/"), "base64");
    if (key.length !== 32) throw new Error(`key "${kid}" must decode to exactly 32 bytes (got ${key.length})`);
    seen.add(kid);
    out.push({ kid, key });
  }
  if (out.length === 0) throw new Error("at least one key is required");
  return out;
}

/** `hostname` or `*.suffix`: dot-separated labels of 1 to 63 letters, digits and inner hyphens. */
function isHostEntry(entry: string): boolean {
  const host = entry.startsWith("*.") ? entry.slice(2) : entry;
  return host.length <= 253 && host.split(".").every((label) => /^[a-z0-9-]{1,63}$/i.test(label) && !label.startsWith("-") && !label.endsWith("-"));
}

export function parseHostList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

/** TLS posture of a MongoDB connection string. */
export function mongoUriTlsIssues(uri: string): string[] {
  const issues: string[] = [];
  const lower = uri.toLowerCase();
  const srv = lower.startsWith("mongodb+srv://");
  const query = lower.includes("?") ? lower.slice(lower.indexOf("?") + 1) : "";
  const params = new URLSearchParams(query);
  const tlsOff = params.get("tls") === "false" || params.get("ssl") === "false";
  const tlsOn = params.get("tls") === "true" || params.get("ssl") === "true";
  if (tlsOff || (!srv && !tlsOn)) issues.push("must use TLS (mongodb+srv:// or tls=true)");
  for (const p of ["tlsallowinvalidcertificates", "tlsallowinvalidhostnames", "tlsinsecure", "sslvalidate"]) {
    const v = params.get(p);
    if (p === "sslvalidate" ? v === "false" : v === "true") issues.push(`must not set ${p}`);
  }
  return issues;
}

/** Whether a mongodb URI carries a password (static credential). */
export function mongoUriHasPassword(uri: string): boolean {
  const m = /^mongodb(\+srv)?:\/\/([^@/]*)@/i.exec(uri);
  return Boolean(m?.[2]?.includes(":"));
}

/* --------------------------------- schema --------------------------------- */

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_ENV: z.enum(["development", "staging", "production", "test"]).default("development"),
    APP_URL: z.url(),
    /** Public base URL that serves game packages (separate origin in production). Not needed with STORAGE_DRIVER=none. */
    GAME_ORIGIN: uploadUrl,
    /** Public base URL for uploaded images/media (CDN in production). Not needed with STORAGE_DRIVER=none. */
    MEDIA_PUBLIC_URL: uploadUrl,

    /** Runtime connection: least-privilege user (readWrite on MONGODB_DB only). */
    MONGODB_URI: z.string().min(1),
    /** Optional privileged connection for scripts only (db:init, bootstrap, migrations, key rotation). Never set in the web runtime. */
    MONGODB_ADMIN_URI: optionalString,
    MONGODB_DB: z.string().min(1).default("blizzardverse"),
    MONGODB_QUERY_TIMEOUT_MS: z.coerce.number().int().min(100).max(60000).default(5000),
    /** SCRAM (password in URI) | X509 (client certificate) | AWS_IAM (MONGODB-AWS, role credentials) | OIDC (workload identity). */
    MONGODB_AUTH_MECHANISM: z.enum(MONGODB_AUTH_MECHANISMS).default("SCRAM"),
    /** X509 only: base64 of the PEM bundle (client certificate + private key). Loaded in memory, never written to disk. */
    MONGODB_TLS_CERT_KEY_PEM: optionalString,
    /** Scripts only: X.509 cert+key (base64 PEM) of the migration user; scripts/lib/admin-env.ts swaps it in. */
    MONGODB_ADMIN_TLS_CERT_KEY_PEM: optionalString,
    /** Optional base64 PEM CA bundle for MongoDB (self-hosted clusters); Atlas uses public CAs. */
    MONGODB_TLS_CA: optionalString,
    /** OIDC only: azure | gcp | k8s built-in provider, or unset to use a token file / VERCEL_OIDC_TOKEN. */
    MONGODB_OIDC_ENVIRONMENT: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["azure", "gcp", "k8s"]).optional()),
    MONGODB_OIDC_TOKEN_RESOURCE: optionalString,
    MONGODB_OIDC_TOKEN_FILE: optionalString,
    /** AWS_IAM: role assumed with a web identity token (Vercel OIDC / EKS IRSA). */
    AWS_ROLE_ARN: optionalString,
    AWS_WEB_IDENTITY_TOKEN_FILE: optionalString,
    AWS_REGION: optionalString,

    REDIS_URL: optionalString,
    /** Optional base64 (or raw) PEM CA bundle for rediss:// with a private CA. */
    REDIS_TLS_CA: optionalString,
    /** Optional Redis ACL user (overrides the URL's user/password). */
    REDIS_USERNAME: optionalString,
    REDIS_PASSWORD: optionalString,
    RATE_LIMIT_DRIVER: z.enum(["redis", "memory"]).default("redis"),
    /** Number of reverse proxies in front of the app whose X-Forwarded-For we trust. 0 = trust none. */
    TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),

    SESSION_SECRET: z.string().min(32),
    SCORE_SIGNING_SECRET: z.string().min(32),
    ANON_ID_SALT: z.string().min(16),
    CRON_SECRET: z.string().min(24),
    /** Keyring for encryption at rest: `kid:base64(32 bytes)`, comma separated, first = active. */
    DATA_ENCRYPTION_KEYS: optionalString,

    /** Extra hostnames (exact or *.suffix) server code may reach via egressFetch. */
    EGRESS_ALLOWLIST: optionalString,

    /** none: nobody can upload games or pictures in the admin; everything else works. */
    STORAGE_DRIVER: z.enum(["local", "s3", "none"]).default("local"),
    STORAGE_LOCAL_DIR: z.string().default(".storage"),
    S3_ENDPOINT: optionalUrl,
    S3_REGION: z.string().default("auto"),
    S3_BUCKET: optionalString,
    S3_ACCESS_KEY_ID: optionalString,
    S3_SECRET_ACCESS_KEY: optionalString,

    MAX_GAME_ZIP_BYTES: z.coerce.number().int().positive().default(50 * 1024 * 1024),
    MAX_GAME_UNZIPPED_BYTES: z.coerce.number().int().positive().default(200 * 1024 * 1024),
    MAX_GAME_FILES: z.coerce.number().int().positive().default(2000),
    MAX_IMAGE_BYTES: z.coerce.number().int().positive().default(5 * 1024 * 1024),

    /** Optional ClamAV daemon for upload scanning (host:port). Must be a private address in production. */
    CLAMAV_ADDRESS: optionalString,

    EMAIL_PROVIDER: z.enum(["none", "console", "resend"]).default("console"),
    RESEND_API_KEY: optionalString,
    EMAIL_FROM: optionalString,

    /** Detection & response (stream B): outbound alert webhook (Slack/Teams/PagerDuty compatible JSON POST). */
    ALERT_WEBHOOK_URL: optionalUrl,
    /** Detection & response: address that receives security alert emails. */
    SECURITY_ALERT_EMAIL: z.preprocess((v) => (v === "" ? undefined : v), z.email().optional()),
    SECURITY_EVENT_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(90),

    ANALYTICS_RETENTION_DAYS: z.coerce.number().int().min(1).max(400).default(90),
    GOOGLE_SITE_VERIFICATION: optionalString,
    SENTRY_DSN: optionalString,
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
    SECURE_COOKIES: bool,
  })
  .superRefine((env, ctx) => {
    const prod = env.NODE_ENV === "production";
    /** Production deployments (CI runs of `next start` use APP_ENV=test and keep http://localhost). */
    const strict = prod && env.APP_ENV !== "test";
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });

    if (prod && env.RATE_LIMIT_DRIVER === "memory" && env.APP_ENV !== "test") {
      issue("RATE_LIMIT_DRIVER", "memory rate limiting is not allowed in production; configure REDIS_URL");
    }
    if (env.RATE_LIMIT_DRIVER === "redis" && !env.REDIS_URL) {
      issue("REDIS_URL", "REDIS_URL is required when RATE_LIMIT_DRIVER=redis");
    }
    if (prod && env.APP_ENV === "production" && env.TRUSTED_PROXY_HOPS === 0) {
      issue("TRUSTED_PROXY_HOPS", "set TRUSTED_PROXY_HOPS (1 on Vercel); with 0 all clients share one rate-limit bucket and an attacker could lock out admin sign-in");
    }
    if (env.STORAGE_DRIVER === "s3") {
      for (const key of ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const) {
        if (!env[key]) issue(key, `${key} is required when STORAGE_DRIVER=s3`);
      }
    }
    if (prod && env.APP_ENV === "production" && env.STORAGE_DRIVER === "local") {
      issue("STORAGE_DRIVER", "local storage is not durable on Vercel; use s3 in production, or none to run without uploads");
    }
    if (env.STORAGE_DRIVER !== "none") {
      for (const key of ["GAME_ORIGIN", "MEDIA_PUBLIC_URL"] as const) if (env[key] === NO_UPLOADS) issue(key, `${key} is required, or set STORAGE_DRIVER=none to run without uploads`);
    }
    if (env.EMAIL_PROVIDER === "resend" && (!env.RESEND_API_KEY || !env.EMAIL_FROM)) {
      issue("RESEND_API_KEY", "RESEND_API_KEY and EMAIL_FROM are required for EMAIL_PROVIDER=resend");
    }
    if (prod && new URL(env.GAME_ORIGIN).origin === new URL(env.APP_URL).origin) {
      issue("GAME_ORIGIN", "GAME_ORIGIN must be a different origin than APP_URL");
    }

    // --- keyring (always validated when present) ---
    if (env.DATA_ENCRYPTION_KEYS) {
      try {
        parseKeyring(env.DATA_ENCRYPTION_KEYS);
      } catch (err) {
        issue("DATA_ENCRYPTION_KEYS", err instanceof Error ? err.message : "invalid keyring");
      }
    } else if (strict) {
      issue("DATA_ENCRYPTION_KEYS", "required in production: `kid:base64key` (32 random bytes, e.g. `k1:$(openssl rand -base64 32)`)");
    }

    for (const h of parseHostList(env.EGRESS_ALLOWLIST)) {
      if (!isHostEntry(h)) issue("EGRESS_ALLOWLIST", `invalid host entry "${h}" (hostname or *.suffix)`);
    }

    // --- database auth ---
    if (env.MONGODB_AUTH_MECHANISM === "X509" && !env.MONGODB_TLS_CERT_KEY_PEM) {
      issue("MONGODB_TLS_CERT_KEY_PEM", "required when MONGODB_AUTH_MECHANISM=X509 (base64 of client cert + key PEM)");
    }
    if (env.MONGODB_AUTH_MECHANISM !== "SCRAM" && mongoUriHasPassword(env.MONGODB_URI)) {
      issue("MONGODB_URI", `must not contain a password when MONGODB_AUTH_MECHANISM=${env.MONGODB_AUTH_MECHANISM}`);
    }
    if (env.MONGODB_AUTH_MECHANISM === "AWS_IAM" && env.AWS_ROLE_ARN && !env.AWS_WEB_IDENTITY_TOKEN_FILE && !process.env.VERCEL_OIDC_TOKEN) {
      issue("AWS_WEB_IDENTITY_TOKEN_FILE", "AWS_ROLE_ARN needs a web identity token (AWS_WEB_IDENTITY_TOKEN_FILE or VERCEL_OIDC_TOKEN)");
    }

    if (!strict) return;

    // --- transport security ---
    for (const key of ["APP_URL", "GAME_ORIGIN", "MEDIA_PUBLIC_URL", "S3_ENDPOINT", "ALERT_WEBHOOK_URL"] as const) {
      const v = env[key];
      if (v && new URL(v).protocol !== "https:") issue(key, `${key} must use https:// in production`);
    }
    if (env.REDIS_URL && !env.REDIS_URL.startsWith("rediss://")) issue("REDIS_URL", "must use rediss:// (TLS) in production");
    for (const key of ["MONGODB_URI", "MONGODB_ADMIN_URI"] as const) {
      const v = env[key];
      if (v) for (const m of mongoUriTlsIssues(v)) issue(key, `${key} ${m} in production`);
    }

    // --- secrets hygiene ---
    const secrets = { SESSION_SECRET: env.SESSION_SECRET, SCORE_SIGNING_SECRET: env.SCORE_SIGNING_SECRET, ANON_ID_SALT: env.ANON_ID_SALT, CRON_SECRET: env.CRON_SECRET };
    const names = Object.keys(secrets) as (keyof typeof secrets)[];
    for (const name of names) {
      for (const m of secretQualityIssues(secrets[name])) issue(name, `${name} ${m}`);
    }
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const a = names[i];
        const b = names[j];
        if (a && b && secrets[a] === secrets[b]) issue(b, `${b} must not reuse the value of ${a}`);
      }
    }
  });

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Validates an environment object without caching (tests, scripts). */
export function parseEnv(source: Record<string, string | undefined>): { ok: true; env: Env } | { ok: false; issues: string[] } {
  const parsed = schema.safeParse(source);
  const issues = parsed.success ? [] : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  // Monetization (Request M-2): NEXT_PUBLIC_* ad config is not part of the server schema but must
  // fail startup when invalid (e.g. H5 ads test mode with NODE_ENV=production, unless APP_ENV=test).
  const nodeEnv = parsed.success ? parsed.data.NODE_ENV : (source.NODE_ENV ?? "development");
  for (const m of monetizationEnvIssues(source, nodeEnv)) issues.push(`${m.key}: ${m.message}`);
  if (parsed.success && issues.length === 0) return { ok: true, env: parsed.data };
  return { ok: false, issues };
}

export function env(): Env {
  if (cached) return cached;
  const parsed = parseEnv(process.env);
  if (!parsed.ok) {
    throw new Error(`Invalid environment configuration:\n${parsed.issues.map((i) => `  - ${i}`).join("\n")}`);
  }
  cached = parsed.env;
  return cached;
}

export function isProduction(): boolean {
  return env().NODE_ENV === "production";
}

/** Cookies get the Secure flag in production or when explicitly forced. */
export function secureCookies(): boolean {
  const e = env();
  return e.SECURE_COOKIES || e.NODE_ENV === "production";
}
