import { NextResponse, type NextRequest } from "next/server";
import { adsCspHostsEnabled } from "@/config/monetization";
import {
  buildCsp,
  buildPermissionsPolicy,
  buildTrustedTypesReportOnlyCsp,
  corsDecision,
  reportingHeaders,
  safeOrigin,
} from "@/server/security/headers";

/**
 * Per-request security headers.
 *
 * Documents (everything except /api and static assets):
 * - CSP with a nonce (Next.js injects it into its own scripts) + strict-dynamic;
 *   img-src/connect-src limited to configured hosts; frame-ancestors 'none';
 *   violations reported to /api/csp-report (report-uri + report-to).
 * - Content-Security-Policy-Report-Only: Trusted Types (require-trusted-types-for
 *   'script') in report-only mode until React/Next/ads are confirmed TT-clean.
 * - Permissions-Policy: powerful features off; fullscreen/gamepad only for self + GAME_ORIGIN.
 * - Admin pages and homepage previews: noindex + no-store.
 *
 * API (/api/*): explicit same-origin CORS policy — preflights from any origin
 * other than APP_URL get 403 and no ACAO header; responses get a locked-down CSP.
 * Static headers (nosniff, CORP, COOP, XFO, HSTS, …) are in next.config.ts.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const appOrigin = safeOrigin(process.env.APP_URL);

  if (pathname.startsWith("/api/") || pathname === "/api") {
    const decision = corsDecision(request.method, request.headers.get("origin"), appOrigin ? [appOrigin] : []);
    if (decision.kind === "reject") {
      return new NextResponse(null, { status: 403, headers: { Vary: "Origin", "Cache-Control": "no-store" } });
    }
    if (decision.kind === "preflight-ok") return new NextResponse(null, { status: 204, headers: decision.headers });
    const res = NextResponse.next();
    res.headers.set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    res.headers.append("Vary", "Origin");
    return res;
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";
  const gameOrigin = safeOrigin(process.env.GAME_ORIGIN);
  const mediaOrigin = safeOrigin(process.env.MEDIA_PUBLIC_URL);
  const csp = buildCsp({ nonce, isDev, appOrigin, gameOrigin, mediaOrigin, ads: adsCspHostsEnabled() });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  requestHeaders.set("x-bv-path", `${pathname}${request.nextUrl.search}`.slice(0, 512));

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("Content-Security-Policy-Report-Only", buildTrustedTypesReportOnlyCsp(appOrigin));
  response.headers.set("Permissions-Policy", buildPermissionsPolicy(gameOrigin));
  for (const [k, v] of Object.entries(reportingHeaders(appOrigin))) response.headers.set(k, v);

  // Admin draft previews of the homepage must never be cached or indexed.
  if (pathname === "/" && request.nextUrl.searchParams.has("preview")) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("Cache-Control", "private, no-store");
  }
  if (pathname.startsWith("/admin")) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico|icon.svg|robots.txt|sitemap.xml).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
    // API: CORS preflight policy + locked-down CSP on JSON responses.
    "/api/:path*",
  ],
};
