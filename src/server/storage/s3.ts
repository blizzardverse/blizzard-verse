import "server-only";
import { AwsClient } from "aws4fetch";
import { egressFetch } from "@/server/security/egress";
import type { PutOptions, StorageDriver } from "./types";
import { assertSafeKey, encodeKeyPath, UnsafeKeyError } from "./keys";

export interface S3Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/**
 * S3-compatible driver (Cloudflare R2, AWS S3, MinIO...) using SigV4 via
 * aws4fetch and path-style URLs: <endpoint>/<bucket>/<key>.
 *
 * aws4fetch only signs; the signed request is sent through `egressFetch`
 * (endpoint host is on the derived egress allowlist, TLS required in
 * production, size cap, no credential forwarding on cross-host redirects).
 */
const MAX_OBJECT_BYTES = 512 * 1024 * 1024;
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
export class S3StorageDriver implements StorageDriver {
  private readonly client: AwsClient;
  private readonly base: string;

  constructor(cfg: S3Config) {
    this.client = new AwsClient({
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
      region: cfg.region,
      service: "s3",
      retries: 0,
    });
    this.base = `${cfg.endpoint.replace(/\/+$/, "")}/${encodeURIComponent(cfg.bucket)}`;
  }

  /** Signs with SigV4 and sends via egressFetch, retrying idempotent requests on 5xx/429 with backoff. */
  private async send(url: string, init: { method: "GET" | "PUT" | "DELETE"; headers?: Record<string, string>; body?: Uint8Array<ArrayBuffer> }): Promise<Response> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 100 * 2 ** attempt + Math.random() * 100));
      try {
        const signed = await this.client.sign(url, init);
        const res = await egressFetch(signed, {}, { purpose: "s3", timeoutMs: 60_000, maxBytes: MAX_OBJECT_BYTES, maxRedirects: 0 });
        if (!RETRYABLE.has(res.status) || attempt === 3) return res;
        lastErr = new Error(`S3 ${init.method} failed with ${res.status}`);
      } catch (err) {
        if (err instanceof Error && err.name === "EgressBlockedError") throw err;
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error("S3 request failed");
  }

  private objectUrl(key: string): string {
    assertSafeKey(key);
    return `${this.base}/${encodeKeyPath(key)}`;
  }

  async put(key: string, body: Buffer | Uint8Array, opts: PutOptions): Promise<void> {
    const headers: Record<string, string> = { "content-type": opts.contentType, "content-length": String(body.byteLength) };
    if (opts.cacheControl) headers["cache-control"] = opts.cacheControl;
    const res = await this.send(this.objectUrl(key), { method: "PUT", headers, body: new Uint8Array(body) });
    if (!res.ok) throw new Error(`S3 PUT failed with ${res.status}`);
    await res.body?.cancel();
  }

  async get(key: string): Promise<Buffer | null> {
    const res = await this.send(this.objectUrl(key), { method: "GET" });
    if (res.status === 404) {
      await res.body?.cancel();
      return null;
    }
    if (!res.ok) throw new Error(`S3 GET failed with ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }

  async delete(key: string): Promise<void> {
    const res = await this.send(this.objectUrl(key), { method: "DELETE" });
    await res.body?.cancel();
    if (!res.ok && res.status !== 404) throw new Error(`S3 DELETE failed with ${res.status}`);
  }

  async deletePrefix(prefix: string): Promise<number> {
    if (!prefix.endsWith("/")) throw new UnsafeKeyError("Prefix must end with /");
    assertSafeKey(prefix, { allowTrailingSlash: true });
    let deleted = 0;
    let token: string | null = null;
    for (let page = 0; page < 10_000; page++) {
      const params = new URLSearchParams({ "list-type": "2", prefix, "max-keys": "1000" });
      if (token) params.set("continuation-token", token);
      const res = await this.send(`${this.base}?${params.toString()}`, { method: "GET" });
      if (!res.ok) throw new Error(`S3 ListObjectsV2 failed with ${res.status}`);
      const xml = await res.text();
      const keys = parseListKeys(xml);
      await runLimited(keys, 8, async (k) => {
        // Listed keys came from the bucket; still refuse anything outside the prefix.
        if (k.startsWith(prefix)) {
          await this.delete(k);
          deleted++;
        }
      });
      token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? (xmlText(xml, "NextContinuationToken") ?? null) : null;
      if (!token) break;
    }
    return deleted;
  }

  async stats(): Promise<null> {
    return null;
  }
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&");
}

export function parseListKeys(xml: string): string[] {
  const out: string[] = [];
  for (const m of xml.matchAll(/<Key>([\s\S]*?)<\/Key>/g)) if (m[1] !== undefined) out.push(decodeXml(m[1]));
  return out;
}

function xmlText(xml: string, tag: string): string | undefined {
  const open = `<${tag}>`;
  const from = xml.indexOf(open);
  const to = from < 0 ? -1 : xml.indexOf(`</${tag}>`, from);
  return to < 0 ? undefined : decodeXml(xml.slice(from + open.length, to));
}

export async function runLimited<T>(items: readonly T[], concurrency: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++] as T;
      await fn(item);
    }
  });
  await Promise.all(workers);
}
