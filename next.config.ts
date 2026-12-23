import type { NextConfig } from "next";
import { adsCspHostsEnabled } from "./src/config/monetization";
import { buildPublicCsp, PLAY_CSP, safeOrigin } from "./src/server/security/headers";

const isProd = process.env.NODE_ENV === "production";

function remoteImagePatterns(): NonNullable<NonNullable<NextConfig["images"]>["remotePatterns"]> {
  const v = process.env.MEDIA_PUBLIC_URL;
  if (!v) return [];
  try {
    const u = new URL(v);
    return [{ protocol: u.protocol === "https:" ? "https" : "http", hostname: u.hostname, port: u.port, pathname: `${u.pathname.replace(/\/$/, "")}/**` }];
  } catch {
    return []; // invalid values are reported by env validation
  }
}

/**
 * Headers for every response. Three zones on top of that:
 * - public pages: prerendered, one fixed CSP (buildPublicCsp);
 * - /play: the built-in games, framed by our own pages only (PLAY_CSP);
 * - /admin and /api: per-request nonce CSP and CORS rules from src/proxy.ts.
 * COEP is not set: ads and embedded games come from hosts that do not opt in to it.
 */
const common = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
  { key: "Origin-Agent-Cluster", value: "?1" },
  ...(isProd ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }] : []),
];
const quiet = "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), midi=(), display-capture=()";
const publicCsp = buildPublicCsp({ isDev: !isProd, ads: adsCspHostsEnabled(), gameOrigin: safeOrigin(process.env.GAME_ORIGIN), mediaOrigin: safeOrigin(process.env.MEDIA_PUBLIC_URL) });
const YEAR = "public, max-age=31536000, immutable";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Never ship source maps of client bundles to browsers.
  productionBrowserSourceMaps: false,
  // Self-contained server bundle for the distroless container path (Dockerfile). Vercel ignores it.
  output: "standalone",
  // The deploy checks the app only. Tests and tooling are checked by `pnpm typecheck`.
  typescript: { tsconfigPath: "tsconfig.build.json" },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: remoteImagePatterns(),
    dangerouslyAllowLocalIP: !isProd,
  },
  experimental: {
    serverActions: { bodySizeLimit: "1mb" },
    // Browsers refuse a build-time script chunk that was changed in transit.
    sri: { algorithm: "sha384" },
  },
  serverExternalPackages: ["@node-rs/argon2", "ioredis", "yauzl"],
  async redirects() {
    return [
      { source: "/categories/strategy", destination: "/categories/action", permanent: true },
      { source: "/categories/casual", destination: "/categories/arcade", permanent: true },
      { source: "/favorites", destination: "/my", permanent: true },
      { source: "/search", destination: "/games", permanent: true },
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: common },
      {
        source: "/((?!admin|api|play).*)",
        headers: [{ key: "Content-Security-Policy", value: publicCsp }, { key: "X-Frame-Options", value: "DENY" }, { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" }, { key: "Permissions-Policy", value: quiet }],
      },
      { source: "/play/:path*", headers: [{ key: "Content-Security-Policy", value: PLAY_CSP }, { key: "X-Frame-Options", value: "SAMEORIGIN" }, { key: "Permissions-Policy", value: quiet }, { key: "X-Robots-Tag", value: "noindex" }, { key: "Cache-Control", value: "public, max-age=0, must-revalidate" }] },
      // Only the start page keeps its name, so it is asked for every time. Everything it loads has a hash in its name or a version in its address.
      { source: "/play/_a/:path*", headers: [{ key: "Cache-Control", value: YEAR }] },
      { source: "/art/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=2592000" }] },
      { source: "/(admin|api)/:path*", headers: [{ key: "X-Frame-Options", value: "DENY" }, { key: "Cross-Origin-Opener-Policy", value: "same-origin" }, { key: "X-DNS-Prefetch-Control", value: "off" }] },
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
      { source: "/admin/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }, { key: "X-Robots-Tag", value: "noindex, nofollow" }] },
    ];
  },
};

export default nextConfig;
