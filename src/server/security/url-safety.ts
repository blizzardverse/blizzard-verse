import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * SSRF and open-redirect defenses.
 *
 * - `isSafeHref` validates links stored by admins (menus, CTAs, banners):
 *   internal paths or https URLs only; no javascript:/data:, no protocol-relative.
 * - `assertAllowedEmbedUrl` validates embed/hosted game URLs against the
 *   admin allowlist (exact host or *.suffix), https only, no credentials/ports.
 * - `safeServerFetch` is the ONLY way server code may fetch an admin-supplied
 *   URL; it builds on `egressFetch` (src/server/security/egress.ts), which resolves
 *   DNS, blocks private/loopback/link-local/metadata ranges, re-validates every
 *   redirect hop, enforces timeout and size cap. Rejections emit `ssrf.blocked`.
 */

export function isSafeInternalPath(href: string): boolean {
  return /^\/(?!\/)[A-Za-z0-9\-._~/?#[\]@!$&'()*+,;=%]*$/.test(href) && !href.includes("\\");
}

export function isSafeHref(href: string): boolean {
  if (isSafeInternalPath(href)) return true;
  try {
    const u = new URL(href);
    return u.protocol === "https:" && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** For post-login `next` params etc.: only same-site relative paths, never absolute URLs. */
export function safeRedirectPath(next: string | null | undefined, fallback = "/admin/dashboard"): string {
  if (!next || !isSafeInternalPath(next) || next.startsWith("/api/")) return fallback;
  return next;
}

export function hostMatchesAllowlist(host: string, allowlist: readonly string[]): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  return allowlist.some((entry) => {
    const e = entry.toLowerCase().trim();
    if (!e) return false;
    if (e.startsWith("*.")) return h.endsWith(e.slice(1)) && h.length > e.length - 1;
    return h === e;
  });
}

export class UnsafeUrlError extends Error {}

export function assertAllowedEmbedUrl(raw: string, allowlist: readonly string[]): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new UnsafeUrlError("Not a valid URL.");
  }
  if (u.protocol !== "https:") throw new UnsafeUrlError("Only https:// URLs are allowed.");
  if (u.username || u.password) throw new UnsafeUrlError("URLs with credentials are not allowed.");
  if (u.port && u.port !== "443") throw new UnsafeUrlError("Custom ports are not allowed.");
  if (isIP(u.hostname.replace(/^\[|\]$/g, ""))) throw new UnsafeUrlError("IP address hosts are not allowed.");
  if (!hostMatchesAllowlist(u.hostname, allowlist)) throw new UnsafeUrlError(`Host ${u.hostname} is not in the embed allowlist.`);
  return u;
}

export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const parts = ip.split(".").map(Number);
    const [a = 0, b = 0] = parts;
    return (
      a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) || a >= 224
    );
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    if (x === "::" || x === "::1") return true;
    if (x.startsWith("::ffff:")) {
      const rest = x.slice(7);
      if (isIP(rest) === 4) return isPrivateAddress(rest);
      // IPv4-mapped in hex form (::ffff:7f00:1)
      const m = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(rest);
      if (!m?.[1] || !m[2]) return true;
      const hi = parseInt(m[1], 16);
      const lo = parseInt(m[2], 16);
      return isPrivateAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    // ULA, link-local, site-local (deprecated), multicast, NAT64, 6to4, Teredo, documentation
    return /^(fc|fd|fe[89ab]|fe[c-f]|ff)/.test(x) || x.startsWith("64:ff9b") || x.startsWith("2001:db8") || x.startsWith("2002:") || /^2001:0?:/.test(x);
  }
  return true;
}

const BLOCKED_HOSTNAMES = /(^localhost$|\.localhost$|\.local$|\.internal$|^metadata\.google\.internal$|^instance-data$)/i;

export async function assertPublicHost(hostname: string): Promise<void> {
  const h = hostname.replace(/^\[|\]$/g, "");
  if (BLOCKED_HOSTNAMES.test(h)) throw new UnsafeUrlError("Internal hostnames are not allowed.");
  if (isIP(h)) {
    if (isPrivateAddress(h)) throw new UnsafeUrlError("Private network addresses are not allowed.");
    return;
  }
  const records = await lookup(h, { all: true, verbatim: true });
  if (records.length === 0) throw new UnsafeUrlError("Host did not resolve.");
  for (const r of records) if (isPrivateAddress(r.address)) throw new UnsafeUrlError("Host resolves to a private network address.");
}

/**
 * Fetch an admin-supplied URL (link checks). Built on `egressFetch`: the per-call
 * `allowlist` (the admin embed allowlist) extends the egress allowlist for this
 * call only, every hop is re-validated against it and against private address
 * ranges, and rejections are reported as `ssrf.blocked` security events.
 */
export async function safeServerFetch(
  raw: string,
  opts: { allowlist?: readonly string[]; method?: "GET" | "HEAD"; timeoutMs?: number; maxBytes?: number; maxRedirects?: number } = {},
): Promise<{ status: number; contentType: string; body: Buffer; finalUrl: string }> {
  const { egressFetch, EgressBlockedError, EgressResponseTooLargeError, emitSecurityEvent } = await import("@/server/security/egress");
  const allowlist = opts.allowlist ?? [];
  try {
    // Embed rules (https, no port/credentials/IP literal, allowlisted host) on the first hop;
    // egressFetch re-checks allowlist + DNS on every hop including redirects.
    assertAllowedEmbedUrl(raw, allowlist);
  } catch (err) {
    if (err instanceof UnsafeUrlError) emitSecurityEvent({ type: "ssrf.blocked", meta: { purpose: "link-check", reason: err.message.slice(0, 120) } });
    throw err;
  }
  try {
    const res = await egressFetch(
      raw,
      { method: opts.method ?? "GET", headers: { "user-agent": "BlizzardVerse-LinkCheck/1.0" } },
      { purpose: "link-check", allowHosts: allowlist, timeoutMs: opts.timeoutMs ?? 5000, maxBytes: opts.maxBytes ?? 1024 * 1024, maxRedirects: opts.maxRedirects ?? 3, blockedEvent: "ssrf.blocked" },
    );
    return { status: res.status, contentType: res.headers.get("content-type") ?? "", body: Buffer.from(await res.arrayBuffer()), finalUrl: res.finalUrl };
  } catch (err) {
    if (err instanceof EgressBlockedError || err instanceof EgressResponseTooLargeError) throw new UnsafeUrlError(err.message);
    throw err;
  }
}
