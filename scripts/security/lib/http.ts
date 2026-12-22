/**
 * Minimal HTTP client for the operator-side posture CLI (not app server code, so it does
 * not go through src/server/security/egress.ts: targets are operator-supplied flags and
 * fixed vendor APIs). Never follows redirects, always times out, caps body size.
 */
export interface HttpResponse {
  status: number;
  headers: Headers;
  body: string;
  url: string;
}

export interface HttpOptions {
  method?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** Max bytes of body kept (rest discarded). */
  maxBody?: number;
}

const DEFAULT_TIMEOUT = 10_000;

export async function httpRequest(url: string, opts: HttpOptions = {}): Promise<HttpResponse> {
  const u = new URL(url);
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error(`unsupported protocol ${u.protocol}`);
  const res = await fetch(u, {
    method: opts.method ?? "GET",
    headers: { "user-agent": "blizzardverse-posture/1.0", ...opts.headers },
    redirect: "manual",
    signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT),
  });
  const max = opts.maxBody ?? 256 * 1024;
  let body = "";
  if (res.body && opts.method !== "HEAD") {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      body += decoder.decode(value, { stream: true });
      if (received >= max) {
        await reader.cancel().catch(() => undefined);
        break;
      }
    }
  }
  return { status: res.status, headers: res.headers, body, url: u.toString() };
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.name === "TimeoutError" ? "timed out" : err.message;
  return "unknown error";
}
