import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { env, parseHostList, type Env } from "@/config/env";
import type { SecurityEventInput, SecurityEventType } from "@/server/security/detection/types";
import { logger } from "@/server/logger";
import { hostMatchesAllowlist, isPrivateAddress } from "@/server/security/url-safety";

/**
 * Egress filtering. `egressFetch` is the ONLY `fetch` server code may use
 * (enforced by the `no-restricted-globals` rule in eslint.config.mjs).
 *
 * Every hop (initial request and each redirect) is checked:
 *  - https only; plain http only to localhost/127.0.0.1/::1 in development/test;
 *  - no credentials in the URL;
 *  - host ∈ allowlist = EGRESS_ALLOWLIST ∪ derived service hosts (S3 endpoint,
 *    Resend, Atlas Admin API, alert webhook, STS for MONGODB-AWS) ∪ per-call
 *    `allowHosts` (server-side sources only, e.g. the admin embed allowlist);
 *  - DNS: every resolved address must be public (no private, loopback,
 *    link-local, CGNAT, metadata, multicast ranges);
 * plus a timeout, a response size cap, bounded manual redirects, and on a
 * cross-host redirect credential headers (Authorization, Cookie, API keys,
 * AWS session tokens) are dropped.
 *
 * Residual risk: Node's fetch re-resolves DNS after our check (no pinning
 * without an undici dependency). DNS rebinding therefore requires control of
 * an allowlisted domain's DNS; the allowlist keeps that set small.
 *
 * Blocked attempts throw `EgressBlockedError` and emit a security event
 * (`egress.blocked`, or `ssrf.blocked` for admin-supplied URLs).
 */

export class EgressBlockedError extends Error {
  constructor(
    message: string,
    readonly reason: EgressBlockReason,
  ) {
    super(message);
    this.name = "EgressBlockedError";
  }
}

export class EgressResponseTooLargeError extends Error {
  constructor() {
    super("Response too large.");
    this.name = "EgressResponseTooLargeError";
  }
}

export type EgressBlockReason = "invalid_url" | "protocol" | "credentials" | "not_allowlisted" | "private_address" | "unresolvable" | "too_many_redirects";

export type EgressDecision = { ok: true } | { ok: false; reason: EgressBlockReason; message: string };

export type Resolver = (host: string) => Promise<string[]>;

export interface EgressPolicy {
  allowlist: readonly string[];
  /** development/test: allow http:// to loopback hosts. */
  allowLocalHttp: boolean;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);
const BLOCKED_HOSTNAMES = /(^|\.)(localhost|local|internal|home\.arpa)$|^metadata\.google\.internal$|^instance-data$/i;

export const defaultResolver: Resolver = async (host) => (await lookup(host, { all: true, verbatim: true })).map((r) => r.address);

function hostOf(u: URL): string {
  return u.hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
}

/** Hosts derived from configuration (services the app is configured to talk to). */
export function derivedAllowlist(e: Env): string[] {
  const out = new Set<string>();
  const addUrl = (v: string | undefined) => {
    if (!v) return;
    try {
      out.add(new URL(v).hostname.toLowerCase());
    } catch {
      /* reported by env validation */
    }
  };
  if (e.STORAGE_DRIVER === "s3") addUrl(e.S3_ENDPOINT);
  if (e.EMAIL_PROVIDER === "resend") out.add("api.resend.com");
  out.add("cloud.mongodb.com"); // Atlas Admin API (posture checks, IP access list automation)
  addUrl(e.ALERT_WEBHOOK_URL);
  if (e.MONGODB_AUTH_MECHANISM === "AWS_IAM" && e.AWS_ROLE_ARN) out.add(e.AWS_REGION ? `sts.${e.AWS_REGION}.amazonaws.com` : "sts.amazonaws.com");
  return [...out];
}

export function egressPolicy(e: Env = env(), extra: readonly string[] = []): EgressPolicy {
  return {
    allowlist: [...parseHostList(e.EGRESS_ALLOWLIST), ...derivedAllowlist(e), ...extra],
    allowLocalHttp: e.NODE_ENV !== "production",
  };
}

/** Decides whether one hop may be fetched. Pure apart from the injected resolver (unit-tested with fake DNS). */
export async function checkEgressTarget(raw: string | URL, policy: EgressPolicy, resolve: Resolver = defaultResolver): Promise<EgressDecision> {
  let u: URL;
  try {
    u = typeof raw === "string" ? new URL(raw) : raw;
  } catch {
    return { ok: false, reason: "invalid_url", message: "Not a valid URL." };
  }
  const host = hostOf(u);
  const localDev = policy.allowLocalHttp && LOCAL_HOSTS.has(host);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && localDev)) {
    return { ok: false, reason: "protocol", message: "Only https:// URLs are allowed." };
  }
  if (u.username || u.password) return { ok: false, reason: "credentials", message: "URLs with credentials are not allowed." };
  if (localDev) return hostMatchesAllowlist(host, policy.allowlist) ? { ok: true } : { ok: false, reason: "not_allowlisted", message: `Host ${host} is not in the egress allowlist.` };
  if (BLOCKED_HOSTNAMES.test(host)) return { ok: false, reason: "private_address", message: "Internal hostnames are not allowed." };
  if (!hostMatchesAllowlist(host, policy.allowlist)) return { ok: false, reason: "not_allowlisted", message: `Host ${host} is not in the egress allowlist.` };
  let addresses: string[];
  if (isIP(host)) addresses = [host];
  else {
    try {
      addresses = await resolve(host);
    } catch {
      return { ok: false, reason: "unresolvable", message: "Host did not resolve." };
    }
  }
  if (addresses.length === 0) return { ok: false, reason: "unresolvable", message: "Host did not resolve." };
  if (addresses.some((a) => isPrivateAddress(a))) return { ok: false, reason: "private_address", message: "Host resolves to a private network address." };
  return { ok: true };
}

/** Header names never forwarded to a different host on redirect. */
const CREDENTIAL_HEADER = /^(authorization|proxy-authorization|cookie|x-api-key|x-amz-security-token|x-amz-content-sha256|x-amz-date|api-key)$|token|secret/i;

export function stripCredentialHeaders(headers: Headers): Headers {
  const out = new Headers();
  headers.forEach((v, k) => {
    if (!CREDENTIAL_HEADER.test(k)) out.set(k, v);
  });
  return out;
}

/** Fire-and-forget security event (detection engine is loaded lazily to avoid import cycles). */
export function emitSecurityEvent(e: SecurityEventInput): void {
  void import("@/server/security/detection")
    .then((m) => m.recordSecurityEvent(e))
    .catch(() => {
      logger.warn("security_event_emit_failed", { type: e.type });
    });
}

export interface EgressOptions {
  /** Why the request is made (logged and attached to security events), e.g. "s3", "email.resend". */
  purpose: string;
  /** Extra hosts allowed for this call (trusted server-side source only, never request input). */
  allowHosts?: readonly string[];
  timeoutMs?: number;
  /** Response body cap in bytes (default 5 MiB). */
  maxBytes?: number;
  maxRedirects?: number;
  /** Event type emitted when blocked (default egress.blocked; admin-supplied URLs use ssrf.blocked). */
  blockedEvent?: Extract<SecurityEventType, "egress.blocked" | "ssrf.blocked">;
  /** Test seam: DNS resolver. */
  resolver?: Resolver;
}

export type EgressBody = string | Uint8Array<ArrayBuffer> | URLSearchParams | null;
export type EgressInit = Omit<RequestInit, "body" | "redirect" | "signal" | "window"> & { body?: EgressBody; signal?: AbortSignal };

/** A fully buffered Response that also carries the URL of the final hop. */
export class EgressResponse extends Response {
  constructor(
    body: Uint8Array | null,
    init: ResponseInit,
    readonly finalUrl: string,
  ) {
    super(body && body.byteLength > 0 ? new Uint8Array(body) : null, init);
  }
}

async function fromRequest(req: Request): Promise<{ url: string; init: EgressInit }> {
  const body = req.method === "GET" || req.method === "HEAD" ? null : new Uint8Array(await req.arrayBuffer());
  return { url: req.url, init: { method: req.method, headers: req.headers, body } };
}

async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") ?? "NaN");
  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel();
    throw new EgressResponseTooLargeError();
  }
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new EgressResponseTooLargeError();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/**
 * The only outbound HTTP client for server code. Returns a buffered Response
 * (status/headers/body) with `finalUrl`; throws EgressBlockedError when a hop
 * is not allowed, EgressResponseTooLargeError past `maxBytes`, AbortError on timeout.
 */
export async function egressFetch(input: string | URL | Request, init: EgressInit = {}, opts: EgressOptions): Promise<EgressResponse> {
  let url: string;
  let reqInit: EgressInit;
  if (input instanceof Request) ({ url, init: reqInit } = await fromRequest(input));
  else {
    url = input.toString();
    reqInit = init;
  }
  const policy = egressPolicy(env(), opts.allowHosts ?? []);
  const maxRedirects = opts.maxRedirects ?? 3;
  const timeoutMs = opts.timeoutMs ?? 10_000;
  let method = (reqInit.method ?? "GET").toUpperCase();
  let headers = new Headers(reqInit.headers);
  let body: EgressBody = reqInit.body ?? null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  reqInit.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const decision = await checkEgressTarget(url, policy, opts.resolver);
      if (!decision.ok) block(url, decision, opts);
      const res = await fetch(url, { ...reqInit, method, headers, body, redirect: "manual", signal: controller.signal });
      if (res.status >= 300 && res.status < 400 && res.status !== 304) {
        const loc = res.headers.get("location");
        await res.body?.cancel();
        if (!loc) throw new EgressBlockedError("Redirect without location.", "invalid_url");
        const next = new URL(loc, url);
        if (next.host !== new URL(url).host) headers = stripCredentialHeaders(headers);
        if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === "POST")) {
          method = method === "HEAD" ? "HEAD" : "GET";
          body = null;
          headers.delete("content-type");
          headers.delete("content-length");
        }
        url = next.toString();
        continue;
      }
      const bytes = method === "HEAD" ? new Uint8Array(0) : await readCapped(res, opts.maxBytes ?? 5 * 1024 * 1024);
      if (method === "HEAD") await res.body?.cancel();
      return new EgressResponse(bytes, { status: res.status, statusText: res.statusText, headers: res.headers }, url);
    }
    block(url, { reason: "too_many_redirects", message: "Too many redirects." }, opts);
  } finally {
    clearTimeout(timer);
    reqInit.signal?.removeEventListener("abort", onAbort);
  }
  throw new EgressBlockedError("Too many redirects.", "too_many_redirects");
}

function block(url: string, d: { reason: EgressBlockReason; message: string }, opts: EgressOptions): never {
  let host = "invalid";
  try {
    host = new URL(url).hostname.slice(0, 253);
  } catch {
    /* keep "invalid" */
  }
  logger.warn("egress_blocked", { purpose: opts.purpose, host, reason: d.reason });
  emitSecurityEvent({ type: opts.blockedEvent ?? "egress.blocked", meta: { purpose: opts.purpose.slice(0, 64), host, reason: d.reason } });
  throw new EgressBlockedError(d.message, d.reason);
}
