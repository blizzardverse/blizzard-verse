import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

function remoteImagePatterns(): NonNullable<NonNullable<NextConfig["images"]>["remotePatterns"]> {
  const out: NonNullable<NonNullable<NextConfig["images"]>["remotePatterns"]> = [];
  for (const v of [process.env.MEDIA_PUBLIC_URL]) {
    if (!v) continue;
    try {
      const u = new URL(v);
      const protocol = u.protocol === "https:" ? "https" : "http";
      out.push({ protocol, hostname: u.hostname, port: u.port, pathname: `${u.pathname.replace(/\/$/, "")}/**` });
    } catch {
      /* invalid values are reported by env validation */
    }
  }
  return out;
}

/**
 * Static security headers for every response (documents, API, static assets).
 * Per-request headers (CSP with nonce, CSP-Report-Only for Trusted Types,
 * Reporting-Endpoints, Permissions-Policy with the runtime GAME_ORIGIN, CORS
 * preflight handling) are set in src/proxy.ts.
 *
 * Decisions:
 * - CORP same-origin: the app's own resources are never needed cross-origin
 *   (games/media are served from GAME_ORIGIN / MEDIA_PUBLIC_URL, not the app).
 * - COEP is NOT set: `require-corp` and `credentialless` both require every
 *   nested iframe document to opt in to COEP as well, which third-party embed
 *   games (arbitrary allowlisted hosts) and ad iframes do not do — they would
 *   be blocked. We don't need cross-origin isolation (no SharedArrayBuffer on
 *   the host page; games run in their own origin).
 * - No Access-Control-Allow-Origin anywhere on the app: the API is same-origin
 *   only; cross-origin preflights are rejected in src/proxy.ts.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
  { key: "Origin-Agent-Cluster", value: "?1" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  ...(isProd ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }] : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Never ship source maps of client bundles to browsers.
  productionBrowserSourceMaps: false,
  // Self-contained server bundle for the distroless container path (Dockerfile). Vercel ignores it.
  output: "standalone",
  // Local dev media is served by the app itself; production uses the CDN origin.
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: remoteImagePatterns(),
    dangerouslyAllowLocalIP: !isProd,
  },
  experimental: {
    serverActions: { bodySizeLimit: "1mb" },
    // Subresource Integrity for build-time JS chunks (supported with Turbopack since 16.2,
    // see node_modules/next/dist/docs/app/guides/content-security-policy.md). Combined
    // with the per-request nonce CSP from src/proxy.ts — the nonce stays the primary control.
    sri: { algorithm: "sha384" },
  },
  serverExternalPackages: ["@node-rs/argon2", "ioredis", "yauzl"],
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
      { source: "/admin/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }, { key: "X-Robots-Tag", value: "noindex, nofollow" }] },
    ];
  },
};

export default nextConfig;
