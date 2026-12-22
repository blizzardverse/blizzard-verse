/**
 * Object storage exposure checks: an unauthenticated ListObjectsV2 on the bucket
 * endpoint and on the public CDN hostnames must never return a listing.
 */
import { errorMessage, httpRequest } from "./http";
import { result, type CheckResult } from "./report";
import type { EnvRecord } from "./env-checks";

export function isListing(body: string): boolean {
  return /<ListBucketResult[\s>]/.test(body);
}

export async function storageChecks(env: EnvRecord, timeoutMs: number): Promise<CheckResult[]> {
  const out: CheckResult[] = [];
  const probes: { id: string; title: string; url: string }[] = [];
  if (env.S3_ENDPOINT && env.S3_BUCKET) {
    const u = new URL(env.S3_ENDPOINT);
    u.pathname = `${u.pathname.replace(/\/$/, "")}/${encodeURIComponent(env.S3_BUCKET)}`;
    u.search = "list-type=2&max-keys=1";
    probes.push({ id: "anon_list.endpoint", title: "Bucket endpoint refuses anonymous list", url: u.toString() });
  } else out.push(result("storage", "anon_list.endpoint", "Bucket endpoint refuses anonymous list", "skip", "S3_ENDPOINT/S3_BUCKET not set"));

  for (const key of ["GAME_ORIGIN", "MEDIA_PUBLIC_URL"] as const) {
    const v = env[key];
    if (!v) continue;
    const u = new URL(v);
    if (u.hostname === "127.0.0.1" || u.hostname === "localhost") {
      out.push(result("storage", `anon_list.${key.toLowerCase()}`, `${key} host refuses listing`, "skip", "local dev storage server"));
      continue;
    }
    probes.push({ id: `anon_list.${key.toLowerCase()}`, title: `${key} host refuses listing`, url: `${u.origin}/?list-type=2&max-keys=1` });
  }

  for (const p of probes) {
    try {
      const r = await httpRequest(p.url, { timeoutMs, maxBody: 8192 });
      if (r.status === 200 && isListing(r.body)) out.push(result("storage", p.id, p.title, "fail", `anonymous listing returned by ${new URL(p.url).host}`));
      else out.push(result("storage", p.id, p.title, "pass", `HTTP ${r.status}`));
    } catch (err) {
      out.push(result("storage", p.id, p.title, "warn", `probe failed: ${errorMessage(err)}`));
    }
  }
  return out;
}
