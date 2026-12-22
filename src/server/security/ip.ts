import "server-only";
import { env } from "@/config/env";

/**
 * Resolve the client IP. X-Forwarded-For is only honoured for the number of
 * proxy hops configured in TRUSTED_PROXY_HOPS (e.g. 1 on Vercel), reading
 * from the right so a client can't spoof it by prepending values.
 */
export function clientIp(headers: Headers): string {
  const hops = env().TRUSTED_PROXY_HOPS;
  if (hops > 0) {
    const xff = headers.get("x-forwarded-for");
    if (xff) {
      const parts = xff.split(",").map((p) => p.trim()).filter(Boolean);
      const candidate = parts[parts.length - hops];
      if (candidate && isPlausibleIp(candidate)) return candidate;
    }
    const real = headers.get("x-real-ip");
    if (real && isPlausibleIp(real)) return real;
  }
  // No trusted proxy: Next.js doesn't expose the socket address in route
  // handlers, so all untrusted traffic shares one bucket per user agent.
  return "untrusted-proxy";
}

function isPlausibleIp(v: string): boolean {
  return /^[0-9a-fA-F:.]{2,45}$/.test(v);
}
