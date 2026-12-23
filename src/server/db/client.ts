import "server-only";
import { readFile } from "node:fs/promises";
import { createSecureContext } from "node:tls";
import { MongoClient, type AuthMechanismProperties, type AWSCredentials, type Db, type MongoClientOptions } from "mongodb";
import { env, type Env } from "@/config/env";

/**
 * Shared MongoClients per server instance (runtime + optional admin). In dev,
 * Next.js HMR would otherwise create a new pool on every reload, so the
 * promises live on globalThis.
 *
 * Transport & auth:
 * - TLS is required in production (env validation) and enforced here with
 *   certificate + hostname verification (`tlsAllowInvalidCertificates:false`,
 *   `tlsAllowInvalidHostnames:false`) and TLS >= 1.2.
 * - MONGODB_AUTH_MECHANISM:
 *   SCRAM    user/password in MONGODB_URI (legacy; static secret).
 *   X509     mutual TLS: client cert+key from MONGODB_TLS_CERT_KEY_PEM (base64 PEM), kept
 *            in memory via a node:tls SecureContext; the DB user is the cert subject. No password.
 *   AWS_IAM  MONGODB-AWS with short-lived role credentials: AssumeRoleWithWebIdentity
 *            (AWS_ROLE_ARN + AWS_WEB_IDENTITY_TOKEN_FILE or VERCEL_OIDC_TOKEN), else ambient
 *            AWS_ACCESS_KEY_ID/SECRET/SESSION_TOKEN, else `@aws-sdk/credential-providers`
 *            if it happens to be installed (optional peer, dynamically imported). No DB password.
 *   OIDC     Atlas workload identity federation: built-in azure/gcp/k8s provider
 *            (MONGODB_OIDC_ENVIRONMENT) or a token read from MONGODB_OIDC_TOKEN_FILE / VERCEL_OIDC_TOKEN.
 * - Least privilege: MONGODB_URI is the runtime user (readWrite on MONGODB_DB only).
 *   MONGODB_ADMIN_URI (optional, scripts only) is used by `adminDb()` for index
 *   creation, bootstrap, migrations and key rotation; falls back to MONGODB_URI.
 */
const globalForMongo = globalThis as unknown as { __bvMongo?: Promise<MongoClient>; __bvMongoAdmin?: Promise<MongoClient> };

function decodePem(value: string): string {
  const v = value.trim();
  return v.startsWith("-----BEGIN") ? v : Buffer.from(v, "base64").toString("utf8");
}

/** Builds driver options for the configured auth mechanism and TLS posture. Exported for tests. */
export function mongoClientOptions(e: Env, uri: string): MongoClientOptions {
  const lower = uri.toLowerCase();
  const tlsRequested = lower.startsWith("mongodb+srv://") || /[?&](tls|ssl)=true/.test(lower);
  const requireTls = (e.NODE_ENV === "production" && e.APP_ENV !== "test") || tlsRequested || e.MONGODB_AUTH_MECHANISM === "X509";
  const opts: MongoClientOptions = {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 30000,
    appName: "blizzardverse",
  };
  if (requireTls) {
    opts.tls = true;
    opts.tlsAllowInvalidCertificates = false;
    opts.tlsAllowInvalidHostnames = false;
    const ca = e.MONGODB_TLS_CA ? decodePem(e.MONGODB_TLS_CA) : undefined;
    if (e.MONGODB_AUTH_MECHANISM === "X509" && e.MONGODB_TLS_CERT_KEY_PEM) {
      const pem = decodePem(e.MONGODB_TLS_CERT_KEY_PEM);
      // cert + key from the same PEM bundle; kept in memory only (no temp file on disk).
      opts.secureContext = createSecureContext({ cert: pem, key: pem, ca, minVersion: "TLSv1.2" });
    } else if (ca) {
      opts.secureContext = createSecureContext({ ca, minVersion: "TLSv1.2" });
    }
  }
  switch (e.MONGODB_AUTH_MECHANISM) {
    case "X509":
      opts.authMechanism = "MONGODB-X509";
      opts.authSource = "$external";
      break;
    case "AWS_IAM":
      opts.authMechanism = "MONGODB-AWS";
      opts.authSource = "$external";
      opts.authMechanismProperties = { AWS_CREDENTIAL_PROVIDER: awsCredentialProvider(e) };
      break;
    case "OIDC": {
      opts.authMechanism = "MONGODB-OIDC";
      opts.authSource = "$external";
      const props: AuthMechanismProperties = {};
      if (e.MONGODB_OIDC_ENVIRONMENT) {
        props.ENVIRONMENT = e.MONGODB_OIDC_ENVIRONMENT;
        if (e.MONGODB_OIDC_TOKEN_RESOURCE) props.TOKEN_RESOURCE = e.MONGODB_OIDC_TOKEN_RESOURCE;
      } else {
        const file = e.MONGODB_OIDC_TOKEN_FILE;
        props.OIDC_CALLBACK = async () => {
          const token = file ? (await readFile(file, "utf8")).trim() : process.env.VERCEL_OIDC_TOKEN;
          if (!token) throw new Error("MONGODB-OIDC: no workload identity token available");
          return { accessToken: token };
        };
      }
      opts.authMechanismProperties = props;
      break;
    }
    case "SCRAM":
      break;
  }
  return opts;
}

/* ------------------------------ AWS credentials ----------------------------- */

let awsCache: AWSCredentials | undefined;

function awsCredentialProvider(e: Env): () => Promise<AWSCredentials> {
  return async () => {
    if (awsCache?.expiration && awsCache.expiration.getTime() - Date.now() > 5 * 60_000) return awsCache;
    if (e.AWS_ROLE_ARN) {
      const token = e.AWS_WEB_IDENTITY_TOKEN_FILE ? (await readFile(e.AWS_WEB_IDENTITY_TOKEN_FILE, "utf8")).trim() : process.env.VERCEL_OIDC_TOKEN;
      if (!token) throw new Error("MONGODB-AWS: no web identity token for AWS_ROLE_ARN");
      awsCache = await assumeRoleWithWebIdentity(e.AWS_ROLE_ARN, token, e.AWS_REGION);
      return awsCache;
    }
    const id = process.env.AWS_ACCESS_KEY_ID;
    const secret = process.env.AWS_SECRET_ACCESS_KEY;
    if (id && secret) return { accessKeyId: id, secretAccessKey: secret, sessionToken: process.env.AWS_SESSION_TOKEN };
    // Optional peer dependency (not installed by default). Variable specifier keeps bundlers/TS from resolving it.
    const spec = "@aws-sdk/credential-providers";
    const mod: unknown = await import(/* webpackIgnore: true */ spec).catch(() => null);
    const factory = mod && typeof mod === "object" && "fromNodeProviderChain" in mod ? mod.fromNodeProviderChain : null;
    if (typeof factory !== "function") throw new Error("MONGODB-AWS: no AWS credentials (set AWS_ROLE_ARN + web identity token)");
    const provider: unknown = factory();
    if (typeof provider !== "function") throw new Error("MONGODB-AWS: invalid credential provider");
    const creds: unknown = await provider();
    if (!isAwsCredentials(creds)) throw new Error("MONGODB-AWS: credential provider returned no credentials");
    awsCache = creds;
    return creds;
  };
}

function isAwsCredentials(v: unknown): v is AWSCredentials {
  return typeof v === "object" && v !== null && "accessKeyId" in v && "secretAccessKey" in v && typeof v.accessKeyId === "string" && typeof v.secretAccessKey === "string";
}

function xmlValue(xml: string, tag: string): string | undefined {
  const open = `<${tag}>`;
  const from = xml.indexOf(open);
  const to = from < 0 ? -1 : xml.indexOf(`</${tag}>`, from);
  const value = to < 0 ? "" : xml.slice(from + open.length, to);
  return value && !value.includes("<") ? value : undefined;
}

/** STS AssumeRoleWithWebIdentity is an unsigned call (the web identity token is the credential). */
async function assumeRoleWithWebIdentity(roleArn: string, token: string, region: string | undefined): Promise<AWSCredentials> {
  const { egressFetch } = await import("@/server/security/egress");
  const host = region ? `sts.${region}.amazonaws.com` : "sts.amazonaws.com";
  const body = new URLSearchParams({
    Action: "AssumeRoleWithWebIdentity",
    Version: "2011-06-15",
    RoleArn: roleArn,
    RoleSessionName: "blizzardverse-mongodb",
    WebIdentityToken: token,
    DurationSeconds: "3600",
  });
  const res = await egressFetch(`https://${host}/`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: body.toString() }, { purpose: "aws-sts", maxBytes: 64 * 1024 });
  const xml = await res.text();
  const accessKeyId = xmlValue(xml, "AccessKeyId");
  const secretAccessKey = xmlValue(xml, "SecretAccessKey");
  const sessionToken = xmlValue(xml, "SessionToken");
  const expiration = xmlValue(xml, "Expiration");
  if (res.status !== 200 || !accessKeyId || !secretAccessKey) throw new Error(`STS AssumeRoleWithWebIdentity failed with ${res.status}`);
  return { accessKeyId, secretAccessKey, sessionToken, expiration: expiration ? new Date(expiration) : undefined };
}

/* --------------------------------- clients --------------------------------- */

function connect(uri: string): Promise<MongoClient> {
  const client = new MongoClient(uri, mongoClientOptions(env(), uri));
  return client.connect();
}

export function mongoClient(): Promise<MongoClient> {
  if (!globalForMongo.__bvMongo) {
    globalForMongo.__bvMongo = connect(env().MONGODB_URI).catch((err: unknown) => {
      globalForMongo.__bvMongo = undefined;
      throw err;
    });
  }
  return globalForMongo.__bvMongo;
}

export async function db(): Promise<Db> {
  const client = await mongoClient();
  return client.db(env().MONGODB_DB);
}

/**
 * Privileged database handle for scripts (index creation, bootstrap, migrations,
 * key rotation). Uses MONGODB_ADMIN_URI when set, otherwise the runtime client.
 * Never call from request handlers.
 */
export async function adminDb(): Promise<Db> {
  const uri = env().MONGODB_ADMIN_URI;
  if (!uri) return db();
  if (!globalForMongo.__bvMongoAdmin) {
    globalForMongo.__bvMongoAdmin = connect(uri).catch((err: unknown) => {
      globalForMongo.__bvMongoAdmin = undefined;
      throw err;
    });
  }
  return (await globalForMongo.__bvMongoAdmin).db(env().MONGODB_DB);
}

/** Default maxTimeMS for queries so a slow query can't hang a request. */
export function queryTimeout(): number {
  return env().MONGODB_QUERY_TIMEOUT_MS;
}

export async function closeMongo(): Promise<void> {
  const p = globalForMongo.__bvMongo;
  const a = globalForMongo.__bvMongoAdmin;
  globalForMongo.__bvMongo = undefined;
  globalForMongo.__bvMongoAdmin = undefined;
  await Promise.all([p ? (await p).close() : null, a ? (await a).close() : null]);
}
