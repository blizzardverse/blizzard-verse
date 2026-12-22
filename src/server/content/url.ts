/** Public address of the site. Never throws, so a half-configured deployment still renders. */
function https(v: string | undefined): string | null {
  if (!v) return null;
  try {
    const u = new URL(v.includes("://") ? v : `https://${v}`);
    return u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** APP_URL when it is a real https address, else the domain Vercel gives the project, else local. */
export function siteUrl(): string {
  return https(process.env.APP_URL?.startsWith("https://") ? process.env.APP_URL : undefined) ?? https(process.env.VERCEL_PROJECT_PRODUCTION_URL) ?? https(process.env.VERCEL_URL) ?? (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
}

export function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${siteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}
