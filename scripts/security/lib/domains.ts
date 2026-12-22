/**
 * Registrable-domain ("site") approximation without a Public Suffix List dependency.
 * Covers common multi-label ccTLD suffixes and the shared hosting suffixes that matter
 * for this project (two *.vercel.app or *.r2.dev hosts are DIFFERENT sites).
 * For anything exotic, verify manually against https://publicsuffix.org/list/.
 */
const MULTI_LABEL_SUFFIXES = new Set([
  // ccTLD second levels
  "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "ltd.uk", "plc.uk",
  "com.au", "net.au", "org.au", "edu.au",
  "co.in", "net.in", "org.in", "firm.in", "gen.in", "ind.in",
  "co.jp", "ne.jp", "or.jp", "co.kr", "co.nz", "org.nz", "co.za",
  "com.br", "com.mx", "com.ar", "com.sg", "com.cn", "com.hk", "com.tw", "com.tr", "com.my",
  // private/shared hosting suffixes (PSL private section)
  "vercel.app", "now.sh", "netlify.app", "pages.dev", "workers.dev", "r2.dev", "github.io",
  "herokuapp.com", "appspot.com", "web.app", "firebaseapp.com", "cloudfront.net",
  "azurewebsites.net", "onrender.com", "fly.dev", "railway.app", "run.app", "up.railway.app",
]);

function isIpLiteral(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":");
}

/** Lower-case registrable domain for a hostname (IP literals and single labels are returned as-is). */
export function registrableDomain(hostname: string): string {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (isIpLiteral(host)) return host;
  const labels = host.split(".");
  if (labels.length <= 2) return host;
  for (let take = Math.min(4, labels.length - 1); take >= 2; take--) {
    const suffix = labels.slice(-take).join(".");
    if (MULTI_LABEL_SUFFIXES.has(suffix)) return labels.slice(-(take + 1)).join(".");
  }
  return labels.slice(-2).join(".");
}

/** "Same site" in the browser sense (scheme-less registrable domain comparison). */
export function sameSite(a: string, b: string): boolean {
  return registrableDomain(new URL(a).hostname) === registrableDomain(new URL(b).hostname);
}
