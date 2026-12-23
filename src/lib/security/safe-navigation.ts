/**
 * URL policy for every dynamic link and programmatic navigation in the client.
 *
 * Pure functions (`safeHref`, `classifyHref`, `safeRedirectPath`, `hostAllowed`)
 * use only the WHATWG `URL` global and are unit-tested in Node. The browser
 * side effects (`safeNavigate`, `safeOpen`, `safeReload`, `safeReplace`) are
 * the ONLY place allowed to touch `window.location` / `window.open` (enforced
 * by `bv-frontend/no-unsafe-navigation` in eslint/frontend-security.mjs).
 *
 * Accepted:
 *  - site-relative paths: "/games/x?y=1#z" (never "//host", "/\\host", "\\host")
 *  - fragments "#id" (opt-in)
 *  - https://… without credentials; programmatic navigation additionally
 *    requires the host to be in an explicit allowlist (exact or "*.suffix")
 *  - mailto: (opt-in, links only)
 * Rejected: javascript:, data:, vbscript:, file:, blob:, http:, protocol-
 * relative, backslash tricks, control/whitespace characters, credentials,
 * over-long values.
 */

export const MAX_HREF_LENGTH = 2048;

// Any ASCII control char, space, DEL, or Unicode line/paragraph separators / BOM / bidi controls.
const FORBIDDEN_CHARS = /[\u0000-\x20\u007f\u00a0\u1680\u2000-\u200f\u2028-\u202f\u205f\u2060\u3000\ufeff\\]/;
const INTERNAL_PATH = /^\/(?![/\\])[A-Za-z0-9\-._~/?#[\]@!$&'()*+,;=%:]*$/;

export interface HrefPolicy {
  /** Allow "#fragment" links. Default true. */
  allowFragment?: boolean;
  /** Allow mailto: links. Default false. */
  allowMailto?: boolean;
  /**
   * External https hosts. `"any"` (default for rendered links) accepts any
   * https host; an array restricts to exact hosts or "*.suffix" entries; `[]`
   * means same-origin only.
   */
  externalHosts?: "any" | readonly string[];
  /** The page's own origin; absolute URLs on it are normalized to paths. */
  currentOrigin?: string;
}

export type ClassifiedHref = { kind: "internal"; href: string } | { kind: "external"; href: string; host: string } | { kind: "mailto"; href: string };

export function hostAllowed(host: string, allowlist: readonly string[]): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  return allowlist.some((entry) => {
    const e = entry.toLowerCase().trim();
    if (!e) return false;
    if (e.startsWith("*.")) return h.endsWith(e.slice(1)) && h.length > e.length - 1;
    return h === e;
  });
}

export function isSafeInternalPath(v: string): boolean {
  return v.length <= MAX_HREF_LENGTH && INTERNAL_PATH.test(v) && !FORBIDDEN_CHARS.test(v);
}

/** Classify and normalize an untrusted href; null if it violates the policy. */
export function classifyHref(input: unknown, policy: HrefPolicy = {}): ClassifiedHref | null {
  if (typeof input !== "string") return null;
  const v = input.trim();
  if (!v || v.length > MAX_HREF_LENGTH || FORBIDDEN_CHARS.test(v)) return null;

  if (v.startsWith("#")) return policy.allowFragment === false ? null : /^#[A-Za-z0-9\-._~%:]*$/.test(v) ? { kind: "internal", href: v } : null;
  if (v.startsWith("/")) return isSafeInternalPath(v) ? { kind: "internal", href: v } : null;

  // Anything else must be an absolute URL with an explicit, allowed scheme.
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) return null;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return null;
  }
  if (u.protocol === "mailto:") {
    if (policy.allowMailto !== true) return null;
    return /^mailto:[^\s<>"'`]+$/i.test(v) ? { kind: "mailto", href: v } : null;
  }
  // Require the canonical "https://" form ("https:host" parses too, but is never what an editor meant).
  if (u.protocol !== "https:" || !/^https:\/\//i.test(v) || u.username || u.password || !u.hostname) return null;
  if (policy.currentOrigin && u.origin === safeOrigin(policy.currentOrigin)) {
    const path = `${u.pathname}${u.search}${u.hash}`;
    return isSafeInternalPath(path) ? { kind: "internal", href: path } : null;
  }
  const hosts = policy.externalHosts ?? "any";
  if (hosts !== "any" && !hostAllowed(u.hostname, hosts)) return null;
  return { kind: "external", href: u.href, host: u.hostname };
}

/** Normalized safe href or null. Rendered links default to: internal, #fragment, any https host. */
export function safeHref(input: unknown, policy: HrefPolicy = {}): string | null {
  return classifyHref(input, policy)?.href ?? null;
}

/** For `?next=` style params: same-site relative paths only, never /api/. */
export function safeRedirectPath(next: unknown, fallback = "/"): string {
  if (typeof next !== "string" || !isSafeInternalPath(next) || /^\/api(\/|$)/i.test(next)) return fallback;
  return next;
}

function safeOrigin(v: string): string {
  try {
    return new URL(v).origin;
  } catch {
    return "";
  }
}

/* ---------------- browser side effects (the only allowed location/open sinks) ---------------- */

interface RouterLike {
  push(href: string): void;
  replace?(href: string): void;
}

export interface NavigateOptions {
  /** Next.js router for client-side transitions of internal paths. */
  router?: RouterLike;
  /** Use history replace instead of push. */
  replace?: boolean;
  /** External https hosts allowed for programmatic navigation. Default: none (same-origin only). */
  externalHosts?: readonly string[];
}

function pageOrigin(): string | undefined {
  return typeof window === "undefined" ? undefined : window.location.origin;
}

/**
 * Navigate to an untrusted URL if (and only if) it passes the policy.
 * Returns false (and does nothing) when blocked.
 */
export function safeNavigate(url: unknown, opts: NavigateOptions = {}): boolean {
  const c = classifyHref(url, { externalHosts: opts.externalHosts ?? [], currentOrigin: pageOrigin(), allowFragment: true });
  if (!c || c.kind === "mailto") {
    warnBlocked(url);
    return false;
  }
  if (c.kind === "internal" && opts.router) {
    if (opts.replace && opts.router.replace) opts.router.replace(c.href);
    else opts.router.push(c.href);
    return true;
  }
  if (typeof window === "undefined") return false;
  // `c` passed the allowlist at the top of this function: same-origin paths and approved hosts only.
  if (opts.replace) window.location.replace(c.href); // nosemgrep: js-open-redirect-from-function
  else window.location.assign(c.href); // nosemgrep: js-open-redirect-from-function
  return true;
}

/** Open an allowlisted https URL (or internal path) in a new tab with noopener+noreferrer. */
export function safeOpen(url: unknown, externalHosts: readonly string[] = []): boolean {
  const c = classifyHref(url, { externalHosts, currentOrigin: pageOrigin(), allowFragment: false });
  if (!c || c.kind === "mailto" || typeof window === "undefined") {
    warnBlocked(url);
    return false;
  }
  window.open(c.href, "_blank", "noopener,noreferrer");
  return true;
}

/** Full reload of the current document (used to drop bfcache-restored admin pages). */
export function safeReload(): void {
  if (typeof window !== "undefined") window.location.reload();
}

function warnBlocked(url: unknown): void {
  if (process.env.NODE_ENV !== "production") {
    console.warn("[security] blocked navigation to an unsafe URL:", typeof url === "string" ? url.slice(0, 120) : typeof url);
  }
}

/**
 * `otpauth://totp/...` provisioning URIs for "add to authenticator" links (MFA setup).
 * Only the totp/hotp types, a secret parameter, no whitespace/control characters. Not a navigation target.
 */
export function safeOtpauthUri(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 1024 || FORBIDDEN_CHARS.test(input)) return null;
  let u: URL;
  try {
    u = new URL(input);
  } catch {
    return null;
  }
  if (u.protocol !== "otpauth:" || (u.host !== "totp" && u.host !== "hotp") || !u.searchParams.get("secret")) return null;
  return input;
}
