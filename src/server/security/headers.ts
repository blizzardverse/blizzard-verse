/**
 * Pure builders for per-request security headers (used by src/proxy.ts, unit-tested).
 * No `server-only` import: the proxy bundle must stay free of server-component markers.
 */

export function safeOrigin(v: string | undefined): string {
  if (!v) return "";
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : "";
  } catch {
    return "";
  }
}

export const CSP_REPORT_PATH = "/api/csp-report";
export const CSP_REPORT_GROUP = "csp-endpoint";
/** Trusted Types policy names the app and its dependencies create (report-only for now). */
export const TRUSTED_TYPES_POLICIES = ["nextjs", "nextjs#bundler", "goog#html", "'allow-duplicates'"];
const AD_HOSTS = ["https://pagead2.googlesyndication.com"];

/**
 * Google AdSense + H5 Games Ads hosts (Request M-1). Only added when monetization
 * is enabled (`adsCspHostsEnabled()` in src/config/monetization.ts) so the default
 * policy stays tight. script-src keeps nonce + 'strict-dynamic' (the loader is
 * nonce'd); the host list there is only a CSP2 fallback.
 */
export const GOOGLE_ADS_CSP = {
  scriptFallback: ["https://pagead2.googlesyndication.com", "https://*.adtrafficquality.google"],
  img: ["https://*.googlesyndication.com", "https://*.g.doubleclick.net", "https://*.google.com", "https://*.gstatic.com", "https://*.adtrafficquality.google"],
  connect: [
    "https://pagead2.googlesyndication.com",
    "https://*.adtrafficquality.google",
    "https://*.g.doubleclick.net",
    "https://csi.gstatic.com",
    "https://www.google.com",
    "https://fundingchoicesmessages.google.com",
  ],
} as const;

export interface CspInput {
  nonce: string;
  isDev: boolean;
  appOrigin: string;
  gameOrigin: string;
  mediaOrigin: string;
  /** Monetization enabled (AdSense / H5 Games Ads): adds GOOGLE_ADS_CSP hosts. */
  ads?: boolean;
}

function list(...items: string[]): string {
  return [...new Set(items.filter(Boolean))].join(" ");
}

/** Enforced CSP for documents. img/connect are limited to configured hosts. */
export function buildCsp(i: CspInput): string {
  const reportUri = i.appOrigin ? `${i.appOrigin}${CSP_REPORT_PATH}` : CSP_REPORT_PATH;
  const imgAds = i.ads ? GOOGLE_ADS_CSP.img : AD_HOSTS;
  const connectAds = i.ads ? GOOGLE_ADS_CSP.connect : AD_HOSTS;
  return [
    "default-src 'self'",
    `script-src ${list("'self'", `'nonce-${i.nonce}'`, "'strict-dynamic'", i.isDev ? "'unsafe-eval'" : "", ...(i.ads ? GOOGLE_ADS_CSP.scriptFallback : []))}`,
    // Inline style attributes are used by React/Next and Tailwind's runtime-free output; scripts stay nonce-only.
    "style-src 'self' 'unsafe-inline'",
    `img-src ${list("'self'", "blob:", "data:", i.mediaOrigin, i.gameOrigin, ...imgAds)}`,
    "font-src 'self'",
    `connect-src ${list("'self'", i.isDev ? "ws:" : "", ...connectAds)}`,
    // Embeds come from the admin allowlist (stored in the database, validated server-side before render),
    // so frames stay https:-wide; the game origin is listed explicitly for dev (http).
    `frame-src ${list("'self'", i.gameOrigin, "https:")}`,
    "media-src 'self'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(i.isDev ? [] : ["upgrade-insecure-requests"]),
    `report-uri ${reportUri}`,
    `report-to ${CSP_REPORT_GROUP}`,
  ].join("; ");
}

/**
 * Policy for the public pages. They are prerendered and served from the CDN, so there is no
 * request to make a nonce for: Next.js needs its own inline bootstrap, everything else has to come
 * from this site. With ads on, scripts, frames and images from https are allowed, which is what
 * Google asks for (its ad scripts load from changing hosts). Plugins, foreign <base> tags,
 * framing by other sites and form posts elsewhere stay blocked. The admin keeps the strict
 * nonce policy from buildCsp().
 */
export function buildPublicCsp(i: { isDev: boolean; ads: boolean; gameOrigin?: string; mediaOrigin?: string }): string {
  const ads = i.ads ? "https:" : "";
  return [
    "default-src 'self'",
    `script-src ${list("'self'", "'unsafe-inline'", i.isDev || i.ads ? "'unsafe-eval'" : "", ads)}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${list("'self'", "blob:", "data:", i.mediaOrigin ?? "", i.gameOrigin ?? "", ads)}`,
    `font-src ${list("'self'", i.ads ? "https://fonts.gstatic.com" : "")}`,
    `connect-src ${list("'self'", i.isDev ? "ws:" : "", ads)}`,
    // Uploaded games may be embeds from hosts the admin has allowed (checked on the server before rendering).
    // The game origin is listed for the places where it has no https: development and the test suites.
    `frame-src ${list("'self'", "https:", i.gameOrigin?.startsWith("http://") ? i.gameOrigin : "")}`,
    "media-src 'self'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(i.isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

/**
 * Policy for the built-in games under /play: nothing from outside, and only this site may frame them.
 * 'wasm-unsafe-eval' lets the 3D model decoder (WebAssembly from our own files) start; eval stays blocked.
 */
export const PLAY_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' blob: data:; media-src 'self' blob: data:; worker-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

/** Report-only policy: Trusted Types rollout (React/Next may not be fully TT-clean yet). */
export function buildTrustedTypesReportOnlyCsp(appOrigin: string): string {
  const reportUri = appOrigin ? `${appOrigin}${CSP_REPORT_PATH}` : CSP_REPORT_PATH;
  return [`require-trusted-types-for 'script'`, `trusted-types ${TRUSTED_TYPES_POLICIES.join(" ")}`, `report-uri ${reportUri}`, `report-to ${CSP_REPORT_GROUP}`].join("; ");
}

export function reportingHeaders(appOrigin: string): Record<string, string> {
  if (!appOrigin) return {};
  const url = `${appOrigin}${CSP_REPORT_PATH}`;
  return {
    "Reporting-Endpoints": `${CSP_REPORT_GROUP}="${url}"`,
    // Legacy header still read by some Chromium versions.
    "Report-To": JSON.stringify({ group: CSP_REPORT_GROUP, max_age: 10_886_400, endpoints: [{ url }] }),
  };
}

/** Powerful features are denied; fullscreen and gamepad are delegated only to self and the game origin. */
export function buildPermissionsPolicy(gameOrigin: string): string {
  const delegated = gameOrigin ? `(self "${gameOrigin}")` : "(self)";
  return [
    "accelerometer=()",
    "ambient-light-sensor=()",
    "browsing-topics=()",
    "camera=()",
    "display-capture=()",
    "geolocation=()",
    "gyroscope=()",
    "hid=()",
    "magnetometer=()",
    "microphone=()",
    "midi=()",
    "payment=()",
    "serial=()",
    "usb=()",
    "xr-spatial-tracking=()",
    `fullscreen=${delegated}`,
    `gamepad=${delegated}`,
  ].join(", ");
}

export type CorsDecision = { kind: "pass" } | { kind: "preflight-ok"; headers: Record<string, string> } | { kind: "reject" };

/**
 * Explicit CORS policy for /api/*: same-origin only. The only allowlisted
 * origin is APP_URL's; any other preflight is rejected, and no response ever
 * carries a wildcard Access-Control-Allow-Origin.
 */
export function corsDecision(method: string, origin: string | null, allowedOrigins: readonly string[]): CorsDecision {
  if (method !== "OPTIONS") return { kind: "pass" };
  if (!origin || !allowedOrigins.includes(origin)) return { kind: "reject" };
  return {
    kind: "preflight-ok",
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE",
      "Access-Control-Allow-Headers": "content-type, x-csrf-token",
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Max-Age": "600",
      Vary: "Origin",
    },
  };
}
