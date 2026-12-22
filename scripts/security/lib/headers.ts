/**
 * Live HTTP posture: security headers, cookie flags, CORS, exposed files, source maps.
 * Analysis functions are pure (take Headers / strings); `liveChecks` does the I/O.
 */
import { errorMessage, httpRequest, type HttpResponse } from "./http";
import { result, type CheckResult, type Status } from "./report";

export function parseCsp(value: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const part of value.split(";")) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    const name = tokens.shift()?.toLowerCase();
    if (name && !out.has(name)) out.set(name, tokens);
  }
  return out;
}

/** Header rules for an HTML document response. */
export function analyzeDocumentHeaders(headers: Headers, https: boolean, label = "page"): CheckResult[] {
  const out: CheckResult[] = [];
  const r = (id: string, title: string, status: Status, detail = "") => out.push(result("headers", `${label}.${id}`, title, status, detail));

  const csp = headers.get("content-security-policy");
  if (!csp) r("csp", "Content-Security-Policy present", "fail", "missing");
  else {
    const d = parseCsp(csp);
    const script = d.get("script-src") ?? d.get("default-src");
    const problems: string[] = [];
    let status: Status = "pass";
    if (!script) {
      status = "fail";
      problems.push("no script-src/default-src");
    } else {
      if (script.includes("'unsafe-eval'")) {
        status = "fail";
        problems.push("script-src allows 'unsafe-eval'");
      }
      const hasNonceOrHash = script.some((t) => /^'(nonce|sha256|sha384|sha512)-/.test(t));
      if (script.includes("'unsafe-inline'") && !hasNonceOrHash) {
        status = "fail";
        problems.push("'unsafe-inline' without nonce/hash");
      }
      if (script.includes("*") || script.includes("https:") || script.includes("http:")) {
        status = "fail";
        problems.push("script-src allows any host");
      }
    }
    if (!d.has("frame-ancestors")) {
      if (status === "pass") status = "warn";
      problems.push("no frame-ancestors");
    }
    if (!d.has("object-src") && !(d.get("default-src") ?? []).includes("'none'")) {
      if (status === "pass") status = "warn";
      problems.push("no object-src 'none'");
    }
    if (!d.has("base-uri")) {
      if (status === "pass") status = "warn";
      problems.push("no base-uri");
    }
    r("csp", "Content-Security-Policy strict", status, problems.join("; ") || "nonce/strict policy");
  }

  const hsts = headers.get("strict-transport-security");
  if (!https) r("hsts", "Strict-Transport-Security", "skip", "target is http://");
  else if (!hsts) r("hsts", "Strict-Transport-Security", "fail", "missing");
  else {
    const maxAge = Number(/max-age=(\d+)/i.exec(hsts)?.[1] ?? "0");
    if (maxAge < 31_536_000) r("hsts", "Strict-Transport-Security", "fail", `max-age=${maxAge} (< 1 year)`);
    else if (!/includesubdomains/i.test(hsts)) r("hsts", "Strict-Transport-Security", "warn", "no includeSubDomains");
    else r("hsts", "Strict-Transport-Security", "pass", hsts);
  }

  const xfo = (headers.get("x-frame-options") ?? "").toUpperCase();
  const fa = csp ? parseCsp(csp).get("frame-ancestors") : undefined;
  if (xfo === "DENY" || xfo === "SAMEORIGIN") r("xfo", "Clickjacking protection", "pass", `X-Frame-Options ${xfo}`);
  else if (fa && !fa.includes("*")) r("xfo", "Clickjacking protection", "warn", "frame-ancestors only (add X-Frame-Options for old browsers)");
  else r("xfo", "Clickjacking protection", "fail", "no X-Frame-Options or frame-ancestors");

  r("nosniff", "X-Content-Type-Options nosniff", (headers.get("x-content-type-options") ?? "").toLowerCase() === "nosniff" ? "pass" : "fail");

  const rp = (headers.get("referrer-policy") ?? "").toLowerCase().split(",").map((s) => s.trim()).pop() ?? "";
  if (["no-referrer", "same-origin", "strict-origin", "strict-origin-when-cross-origin"].includes(rp)) r("referrer", "Referrer-Policy strict", "pass", rp);
  else if (!rp) r("referrer", "Referrer-Policy strict", "warn", "missing (browser default applies)");
  else r("referrer", "Referrer-Policy strict", "fail", rp);

  r("permissions", "Permissions-Policy present", headers.get("permissions-policy") ? "pass" : "warn", headers.get("permissions-policy") ? "" : "missing");
  const corp = headers.get("cross-origin-resource-policy");
  r("corp", "Cross-Origin-Resource-Policy", corp ? "pass" : "warn", corp ?? "missing");
  const coop = headers.get("cross-origin-opener-policy");
  r("coop", "Cross-Origin-Opener-Policy", coop ? "pass" : "warn", coop ?? "missing");

  const powered = headers.get("x-powered-by");
  r("powered_by", "No X-Powered-By", powered ? "fail" : "pass", powered ? `leaks: ${powered}` : "");
  const server = headers.get("server");
  r("server", "Server header without version", server && /\d/.test(server) ? "warn" : "pass", server ?? "absent");
  return out;
}

export interface ParsedCookie {
  name: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: string | null;
  path: string | null;
  domain: string | null;
}

export function parseSetCookie(value: string): ParsedCookie {
  const [pair = "", ...attrs] = value.split(";");
  const name = pair.split("=")[0]?.trim() ?? "";
  const attr = (n: string) => attrs.map((a) => a.trim()).find((a) => a.toLowerCase().startsWith(n));
  const val = (n: string) => {
    const a = attr(`${n}=`);
    return a ? a.slice(n.length + 1) : null;
  };
  return { name, secure: Boolean(attr("secure")), httpOnly: Boolean(attr("httponly")), sameSite: val("samesite"), path: val("path"), domain: val("domain") };
}

/** Cookie rules: Secure on https, HttpOnly for session-like cookies, __Host- prefix honoured. */
export function analyzeCookies(setCookies: readonly string[], https: boolean): CheckResult[] {
  if (setCookies.length === 0) return [result("headers", "cookies", "Cookie flags", "skip", "no Set-Cookie on the probed responses")];
  const problems: string[] = [];
  let status: Status = "pass";
  for (const c of setCookies.map(parseSetCookie)) {
    if (https && !c.secure) {
      status = "fail";
      problems.push(`${c.name}: no Secure`);
    }
    const sessionLike = /sess|auth|token|anon|id$/i.test(c.name) && !/csrf/i.test(c.name);
    if (sessionLike && !c.httpOnly) {
      status = "fail";
      problems.push(`${c.name}: no HttpOnly`);
    }
    if (!c.sameSite) {
      if (status === "pass") status = "warn";
      problems.push(`${c.name}: no SameSite`);
    } else if (c.sameSite.toLowerCase() === "none" && !c.secure) {
      status = "fail";
      problems.push(`${c.name}: SameSite=None without Secure`);
    }
    if (c.name.startsWith("__Host-") && (c.domain !== null || c.path !== "/" || !c.secure)) {
      status = "fail";
      problems.push(`${c.name}: violates __Host- rules`);
    }
    if (c.domain && https) {
      if (status === "pass") status = "warn";
      problems.push(`${c.name}: Domain=${c.domain} widens scope to subdomains`);
    }
  }
  return [result("headers", "cookies", "Cookie flags", status, problems.join("; ") || `${setCookies.length} cookie(s) OK`)];
}

/** CORS: an attacker origin must not be reflected (especially with credentials). */
export function analyzeCors(headers: Headers, probeOrigin: string): CheckResult {
  const acao = headers.get("access-control-allow-origin");
  const creds = (headers.get("access-control-allow-credentials") ?? "").toLowerCase() === "true";
  if (!acao) return result("headers", "cors", "CORS does not trust foreign origins", "pass", "no ACAO for foreign origin");
  if (acao === probeOrigin) return result("headers", "cors", "CORS does not trust foreign origins", "fail", `reflects arbitrary Origin${creds ? " WITH credentials" : ""}`);
  if (acao === "*") return result("headers", "cors", "CORS does not trust foreign origins", creds ? "fail" : "warn", "Access-Control-Allow-Origin: *");
  return result("headers", "cors", "CORS does not trust foreign origins", "pass", `ACAO ${acao}`);
}

const EXPOSED_PATHS = ["/.env", "/.env.local", "/.git/config", "/.git/HEAD", "/package.json", "/next.config.ts", "/.next/server/app-paths-manifest.json", "/server.js"];

async function safe(fn: () => Promise<HttpResponse>): Promise<HttpResponse | Error> {
  try {
    return await fn();
  } catch (err) {
    return new Error(errorMessage(err));
  }
}

export interface LiveOptions {
  timeoutMs: number;
  /** Optional asset URL on GAME_ORIGIN (headers applied by the CDN transform rules). */
  gameUrl?: string;
}

export async function liveChecks(baseUrl: string, opts: LiveOptions): Promise<CheckResult[]> {
  const out: CheckResult[] = [];
  const base = new URL(baseUrl);
  const https = base.protocol === "https:";
  const to = (p: string) => new URL(p, base).toString();

  const home = await safe(() => httpRequest(to("/"), { timeoutMs: opts.timeoutMs }));
  if (home instanceof Error) return [result("headers", "reachable", `GET ${base.origin}/`, "fail", home.message)];
  out.push(result("headers", "reachable", `GET ${base.origin}/`, home.status < 500 ? "pass" : "fail", `HTTP ${home.status}`));
  out.push(...analyzeDocumentHeaders(home.headers, https, "home"));

  // Admin login: cache + robots + cookies (HEAD first, GET fallback for Set-Cookie).
  const cookies: string[] = [...home.headers.getSetCookie()];
  const headRes = await safe(() => httpRequest(to("/admin/login"), { method: "HEAD", timeoutMs: opts.timeoutMs }));
  let admin = headRes;
  if (!(admin instanceof Error) && admin.headers.getSetCookie().length === 0) admin = await safe(() => httpRequest(to("/admin/login"), { timeoutMs: opts.timeoutMs }));
  if (admin instanceof Error) out.push(result("headers", "admin.reachable", "GET /admin/login", "fail", admin.message));
  else {
    cookies.push(...admin.headers.getSetCookie());
    const cc = (admin.headers.get("cache-control") ?? "").toLowerCase();
    out.push(result("headers", "admin.cache", "/admin not cacheable", cc.includes("no-store") ? "pass" : "fail", cc || "no Cache-Control"));
    const robots = (admin.headers.get("x-robots-tag") ?? "").toLowerCase();
    out.push(result("headers", "admin.noindex", "/admin noindex", robots.includes("noindex") ? "pass" : "warn", robots || "no X-Robots-Tag"));
    if (admin.status < 300) out.push(...analyzeDocumentHeaders(admin.headers, https, "admin").filter((c) => c.id.endsWith(".csp") || c.id.endsWith(".xfo")));
  }
  out.push(...analyzeCookies(cookies, https));

  // CORS on the public API with a hostile Origin.
  const probeOrigin = "https://posture-probe.invalid";
  const cors = await safe(() => httpRequest(to("/api/v1/categories"), { headers: { origin: probeOrigin }, timeoutMs: opts.timeoutMs }));
  out.push(cors instanceof Error ? result("headers", "cors", "CORS does not trust foreign origins", "warn", cors.message) : analyzeCors(cors.headers, probeOrigin));

  // http -> https redirect.
  if (https) {
    const plain = new URL(base);
    plain.protocol = "http:";
    const r = await safe(() => httpRequest(plain.toString(), { timeoutMs: opts.timeoutMs }));
    if (r instanceof Error) out.push(result("headers", "https_redirect", "http:// redirects to https://", "pass", `plain http not served (${r.message})`));
    else {
      const loc = r.headers.get("location") ?? "";
      out.push(result("headers", "https_redirect", "http:// redirects to https://", r.status >= 300 && r.status < 400 && loc.startsWith("https://") ? "pass" : "fail", `HTTP ${r.status} ${loc}`));
    }
  }

  // Sensitive files must not be served.
  const exposed: string[] = [];
  for (const p of EXPOSED_PATHS) {
    const r = await safe(() => httpRequest(to(p), { timeoutMs: opts.timeoutMs, maxBody: 4096 }));
    if (!(r instanceof Error) && r.status === 200 && !/<html/i.test(r.body)) exposed.push(p);
  }
  out.push(result("headers", "exposed_files", "No source/secret files served", exposed.length ? "fail" : "pass", exposed.length ? exposed.join(", ") : `${EXPOSED_PATHS.length} paths probed`));

  // Production source maps must not be public.
  const chunk = /\/_next\/static\/[^"'\s]+\.js/.exec(home.body)?.[0];
  if (!chunk) out.push(result("headers", "sourcemaps", "No public source maps", "skip", "no /_next/static chunk referenced on /"));
  else {
    const r = await safe(() => httpRequest(to(`${chunk}.map`), { timeoutMs: opts.timeoutMs, maxBody: 2048 }));
    const leaked = !(r instanceof Error) && r.status === 200 && r.body.includes('"mappings"');
    out.push(result("headers", "sourcemaps", "No public source maps", leaked ? "fail" : "pass", leaked ? `${chunk}.map is served` : `${chunk}.map not served`));
  }

  if (opts.gameUrl) {
    const g = await safe(() => httpRequest(opts.gameUrl ?? "", { timeoutMs: opts.timeoutMs, maxBody: 4096 }));
    if (g instanceof Error) out.push(result("headers", "game.reachable", "Game origin reachable", "fail", g.message));
    else {
      const csp = g.headers.get("content-security-policy");
      const fa = csp ? parseCsp(csp).get("frame-ancestors") : undefined;
      out.push(result("headers", "game.csp", "Game origin CSP with frame-ancestors", fa && !fa.includes("*") ? "pass" : "fail", csp ?? "no CSP"));
      out.push(result("headers", "game.nosniff", "Game origin nosniff", (g.headers.get("x-content-type-options") ?? "") === "nosniff" ? "pass" : "fail"));
      const acao = g.headers.get("access-control-allow-credentials");
      out.push(result("headers", "game.cors", "Game origin no credentialed CORS", acao === "true" ? "fail" : "pass"));
      if (new URL(opts.gameUrl).origin === base.origin) out.push(result("headers", "game.origin", "Game served from a separate origin", "fail", "same origin as site"));
    }
  }
  return out;
}
