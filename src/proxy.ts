import { NextResponse, type NextRequest } from "next/server";
import { parseEnv } from "@/config/env";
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
 * Per-request security headers for the admin and the API. The public pages are prerendered and
 * never come through here: their fixed headers are in next.config.ts, which keeps them on the CDN.
 *
 * Admin documents:
 * - CSP with a nonce (Next.js injects it into its own scripts) + strict-dynamic;
 *   img-src/connect-src limited to configured hosts; frame-ancestors 'none';
 *   violations reported to /api/csp-report (report-uri + report-to).
 * - Content-Security-Policy-Report-Only: Trusted Types (require-trusted-types-for 'script').
 * - Permissions-Policy: powerful features off. noindex + no-store.
 *
 * API (/api/*): explicit same-origin CORS policy. Preflights from any origin
 * other than APP_URL get 403 and no ACAO header; responses get a locked-down CSP.
 */
let configured: boolean | undefined;
/** The admin and the API need the database, Redis and the secrets. The public site does not, and never gets here. */
function servicesOff(isApi: boolean): NextResponse | null {
  if (configured === undefined) {
    const parsed = parseEnv(process.env);
    configured = parsed.ok;
    if (!parsed.ok) console.warn(JSON.stringify({ level: "warn", msg: "services_off", issues: parsed.issues.slice(0, 20) }));
  }
  if (configured) return null;
  const headers = { "Cache-Control": "no-store", "Retry-After": "3600", "X-Robots-Tag": "noindex", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" };
  if (isApi) return NextResponse.json({ error: { code: "unavailable", message: "This feature is not switched on." } }, { status: 503, headers });
  const page = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Admin is not set up</title><body style="font:18px/1.6 system-ui;max-width:34em;margin:14vh auto;padding:0 20px;color:#141b45;background:#f4f8ff"><h1>The admin is not set up yet</h1><p>The games and the public site work without it. To use the admin, add the database and secret settings to this deployment, then deploy again. The server log lists what is missing, and the README explains each setting.</p><p><a href="/">Back to the games</a></p></body></html>';
  return new NextResponse(page, { status: 503, headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const appOrigin = safeOrigin(process.env.APP_URL);
  const off = servicesOff(pathname === "/api" || pathname.startsWith("/api/"));
  if (off) return off;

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

  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    {
      source: "/admin/:path*",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
    // API: CORS preflight policy + locked-down CSP on JSON responses.
    "/api/:path*",
  ],
};
