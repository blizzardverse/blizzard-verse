/**
 * MongoDB Atlas Admin API (v2) posture checks with programmatic API keys (HTTP Digest).
 * Read-only: only GET requests. Give the key the "Project Read Only" role.
 * Atlas service accounts (OAuth client credentials) are the newer alternative; digest keys
 * are still supported and need no extra dependency.
 */
import { z } from "zod";
import { digestAuthorization, parseDigestChallenge } from "./digest";
import { errorMessage, httpRequest } from "./http";
import { result, type CheckResult } from "./report";

const ATLAS_BASE = "https://cloud.mongodb.com";

export interface AtlasCredentials {
  publicKey: string;
  privateKey: string;
  projectId: string;
}

class AtlasError extends Error {}

async function atlasGet<T>(creds: AtlasCredentials, path: string, version: string, schema: z.ZodType<T>, timeoutMs: number): Promise<T> {
  const uri = `/api/atlas/v2${path}`;
  const url = `${ATLAS_BASE}${uri}`;
  const accept = `application/vnd.atlas.${version}+json`;
  const first = await httpRequest(url, { headers: { accept }, timeoutMs, maxBody: 4096 });
  let res = first;
  if (first.status === 401) {
    const ch = parseDigestChallenge(first.headers.get("www-authenticate"));
    if (!ch) throw new AtlasError("Atlas did not offer Digest auth");
    const authorization = digestAuthorization(ch, { username: creds.publicKey, password: creds.privateKey, method: "GET", uri });
    res = await httpRequest(url, { headers: { accept, authorization }, timeoutMs, maxBody: 2 * 1024 * 1024 });
  }
  if (res.status === 401 || res.status === 403) throw new AtlasError(`HTTP ${res.status}: API key lacks access (needs Project Read Only) or the caller IP is not on the key's access list`);
  if (res.status !== 200) throw new AtlasError(`HTTP ${res.status} for ${path}`);
  let json: unknown;
  try {
    json = JSON.parse(res.body);
  } catch {
    throw new AtlasError(`invalid JSON for ${path}`);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new AtlasError(`unexpected response shape for ${path}: ${parsed.error.issues[0]?.message ?? ""}`);
  return parsed.data;
}

const accessListSchema = z.object({ results: z.array(z.object({ cidrBlock: z.string().optional(), ipAddress: z.string().optional(), awsSecurityGroup: z.string().optional(), comment: z.string().optional() })) });
const clustersSchema = z.object({
  results: z.array(
    z.object({
      name: z.string(),
      backupEnabled: z.boolean().optional(),
      pitEnabled: z.boolean().optional(),
      encryptionAtRestProvider: z.string().optional(),
      terminationProtectionEnabled: z.boolean().optional(),
      paused: z.boolean().optional(),
    }),
  ),
});
const processArgsSchema = z.object({ minimumEnabledTlsProtocol: z.string().optional(), javascriptEnabled: z.boolean().optional() });
const auditSchema = z.object({ enabled: z.boolean(), auditFilter: z.string().optional(), auditAuthorizationSuccess: z.boolean().optional() });
const usersSchema = z.object({
  results: z.array(
    z.object({
      username: z.string(),
      databaseName: z.string(),
      x509Type: z.string().optional(),
      awsIAMType: z.string().optional(),
      ldapAuthType: z.string().optional(),
      oidcAuthType: z.string().optional(),
      roles: z.array(z.object({ roleName: z.string(), databaseName: z.string() })).optional(),
      scopes: z.array(z.object({ name: z.string(), type: z.string() })).optional(),
    }),
  ),
});

/** Pure: evaluate an access list. */
export function evaluateAccessList(entries: z.infer<typeof accessListSchema>["results"]): CheckResult {
  const open = entries.filter((e) => e.cidrBlock === "0.0.0.0/0" || e.cidrBlock === "::/0");
  if (open.length) return result("atlas", "access_list", "IP access list not open to the internet", "fail", `${open.map((e) => e.cidrBlock).join(", ")} present`);
  const wide = entries.filter((e) => {
    const bits = Number(e.cidrBlock?.split("/")[1] ?? "32");
    return e.cidrBlock !== undefined && !e.cidrBlock.includes(":") && bits < 16;
  });
  if (wide.length) return result("atlas", "access_list", "IP access list not open to the internet", "warn", `very wide ranges: ${wide.map((e) => e.cidrBlock).join(", ")}`);
  return result("atlas", "access_list", "IP access list not open to the internet", "pass", `${entries.length} entr${entries.length === 1 ? "y" : "ies"}`);
}

const PASSWORDLESS = (u: z.infer<typeof usersSchema>["results"][number]) =>
  (u.x509Type && u.x509Type !== "NONE") || (u.awsIAMType && u.awsIAMType !== "NONE") || (u.oidcAuthType && u.oidcAuthType !== "NONE") || (u.ldapAuthType && u.ldapAuthType !== "NONE");

const BROAD_ROLES = new Set(["atlasAdmin", "readWriteAnyDatabase", "dbAdminAnyDatabase", "userAdminAnyDatabase", "clusterAdmin", "root", "backup", "restore"]);

/** Pure: evaluate database users (static passwords, broad roles, missing cluster scopes). */
export function evaluateUsers(users: z.infer<typeof usersSchema>["results"]): CheckResult[] {
  const out: CheckResult[] = [];
  const pw = users.filter((u) => !PASSWORDLESS(u));
  out.push(pw.length ? result("atlas", "users.static_password", "No password-based DB users", "warn", `SCRAM users: ${pw.map((u) => u.username).join(", ")}`) : result("atlas", "users.static_password", "No password-based DB users", "pass", `${users.length} user(s), all certificate/IAM/OIDC`));
  const broad = users.filter((u) => (u.roles ?? []).some((r) => BROAD_ROLES.has(r.roleName)));
  out.push(broad.length ? result("atlas", "users.least_privilege", "DB users least-privilege", "warn", broad.map((u) => `${u.username}: ${(u.roles ?? []).filter((r) => BROAD_ROLES.has(r.roleName)).map((r) => r.roleName).join("/")}`).join("; ")) : result("atlas", "users.least_privilege", "DB users least-privilege", "pass"));
  const unscoped = users.filter((u) => !u.scopes || u.scopes.length === 0);
  out.push(unscoped.length ? result("atlas", "users.scoped", "DB users scoped to clusters", "warn", `unscoped (all clusters): ${unscoped.map((u) => u.username).join(", ")}`) : result("atlas", "users.scoped", "DB users scoped to clusters", "pass"));
  return out;
}

export async function atlasChecks(creds: AtlasCredentials, timeoutMs: number): Promise<CheckResult[]> {
  const out: CheckResult[] = [];
  const g = `/groups/${encodeURIComponent(creds.projectId)}`;
  const step = async (id: string, title: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      out.push(result("atlas", id, title, "fail", errorMessage(err)));
    }
  };

  await step("access_list", "IP access list not open to the internet", async () => {
    const list = await atlasGet(creds, `${g}/accessList?itemsPerPage=500`, "2023-01-01", accessListSchema, timeoutMs);
    out.push(evaluateAccessList(list.results));
  });

  let clusterNames: string[] = [];
  await step("clusters", "Clusters reachable via API", async () => {
    const clusters = await atlasGet(creds, `${g}/clusters?itemsPerPage=100`, "2024-08-05", clustersSchema, timeoutMs);
    clusterNames = clusters.results.map((c) => c.name);
    if (clusters.results.length === 0) out.push(result("atlas", "clusters", "Dedicated clusters present", "warn", "no dedicated clusters (Flex/M0 tiers lack backups, auditing and customer KMS)"));
    for (const c of clusters.results) {
      out.push(result("atlas", `cluster.${c.name}.backup`, `${c.name}: cloud backups on`, c.backupEnabled ? "pass" : "fail", c.backupEnabled ? "" : "backupEnabled=false"));
      out.push(result("atlas", `cluster.${c.name}.pitr`, `${c.name}: point-in-time restore`, c.pitEnabled ? "pass" : "warn", c.pitEnabled ? "" : "pitEnabled=false"));
      const kms = c.encryptionAtRestProvider ?? "NONE";
      out.push(result("atlas", `cluster.${c.name}.kms`, `${c.name}: customer-key encryption at rest`, kms !== "NONE" ? "pass" : "warn", kms !== "NONE" ? `provider ${kms}` : "only Atlas-managed volume encryption (no customer KMS); see infra/terraform/atlas kms_enabled"));
      out.push(result("atlas", `cluster.${c.name}.termination`, `${c.name}: termination protection`, c.terminationProtectionEnabled ? "pass" : "warn"));
    }
  });

  for (const name of clusterNames) {
    await step(`cluster.${name}.tls`, `${name}: TLS >= 1.2`, async () => {
      const a = await atlasGet(creds, `${g}/clusters/${encodeURIComponent(name)}/processArgs`, "2024-08-05", processArgsSchema, timeoutMs);
      const tls = a.minimumEnabledTlsProtocol ?? "unknown";
      out.push(result("atlas", `cluster.${name}.tls`, `${name}: TLS >= 1.2`, tls === "TLS1_2" || tls === "TLS1_3" ? "pass" : "fail", `minimumEnabledTlsProtocol=${tls}`));
      out.push(result("atlas", `cluster.${name}.js`, `${name}: server-side JavaScript disabled`, a.javascriptEnabled === false ? "pass" : "warn", a.javascriptEnabled === false ? "" : "javascriptEnabled (enables $where/$function)"));
    });
  }

  await step("auditing", "Database auditing enabled", async () => {
    const a = await atlasGet(creds, `${g}/auditLog`, "2023-01-01", auditSchema, timeoutMs);
    out.push(result("atlas", "auditing", "Database auditing enabled", a.enabled ? "pass" : "fail", a.enabled ? "" : "auditLog.enabled=false"));
  });

  await step("users", "Database users", async () => {
    const u = await atlasGet(creds, `${g}/databaseUsers?itemsPerPage=500`, "2023-01-01", usersSchema, timeoutMs);
    out.push(...evaluateUsers(u.results));
  });
  return out;
}
