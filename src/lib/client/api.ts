/**
 * Typed fetch wrapper for the public (and admin) JSON APIs.
 * Errors are normalized to ApiClientError with the server's error code,
 * field messages and Retry-After (for 429s).
 */
import type { ApiErrorDTO } from "@/types/dto";
import { safeJsonParse } from "@/lib/security/json";

/** Max JSON response accepted by the client (admin lists included). */
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

/**
 * Only same-origin, site-relative API paths. Absolute or protocol-relative
 * URLs are refused so the helper can never send cookies/CSRF headers to a
 * third party (credentials are always "same-origin").
 */
export function assertSameOriginPath(path: string): void {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || path.includes("\\") || /[\u0000-\u001f\u007f]/.test(path)) {
    throw new TypeError("apiFetch only accepts site-relative paths (\"/api/...\").");
  }
}

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields: Record<string, string> = {},
    public readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
  get isRateLimited(): boolean {
    return this.status === 429;
  }
  get isNetwork(): boolean {
    return this.status === 0;
  }
}

export interface ApiFetchInit extends Omit<RequestInit, "body"> {
  /** JSON body; serialized and sent with content-type application/json. */
  json?: unknown;
  body?: BodyInit;
  timeoutMs?: number;
}

function isApiErrorBody(v: unknown): v is ApiErrorDTO {
  if (typeof v !== "object" || v === null || !("error" in v)) return false;
  const e = (v as { error: unknown }).error;
  return typeof e === "object" && e !== null && typeof (e as { message?: unknown }).message === "string";
}

export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

export async function apiFetch<T>(path: string, init: ApiFetchInit = {}): Promise<T> {
  assertSameOriginPath(path);
  const { json, timeoutMs = 15_000, headers, signal, ...rest } = init;
  const h = new Headers(headers);
  h.set("accept", "application/json");
  let body = init.body;
  if (json !== undefined) {
    h.set("content-type", "application/json");
    body = JSON.stringify(json);
  }

  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) ctrl.abort(signal.reason);
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(new DOMException("Timed out", "TimeoutError")), timeoutMs);

  let res: Response;
  try {
    res = await fetch(path, { ...rest, headers: h, body, signal: ctrl.signal, credentials: "same-origin", mode: "same-origin" });
  } catch (err) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    if (err instanceof DOMException && (err.name === "TimeoutError" || ctrl.signal.reason instanceof DOMException)) {
      throw new ApiClientError(0, "timeout", "The request took too long. Check your connection and try again.");
    }
    throw new ApiClientError(0, "network_error", "Couldn't reach the server. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = safeJsonParse(text, { maxBytes: MAX_RESPONSE_BYTES, maxDepth: 64 });
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const retry = Number(res.headers.get("retry-after"));
    const retryAfter = Number.isFinite(retry) && retry > 0 ? retry : null;
    if (isApiErrorBody(data)) {
      throw new ApiClientError(res.status, data.error.code, data.error.message, data.error.fields ?? {}, retryAfter);
    }
    throw new ApiClientError(res.status, res.status === 429 ? "rate_limited" : "http_error", defaultMessage(res.status), {}, retryAfter);
  }
  return data as T;
}

function defaultMessage(status: number): string {
  if (status === 429) return "Too many requests. Please wait a moment and try again.";
  if (status === 404) return "That couldn't be found.";
  if (status >= 500) return "Something went wrong on our side. Please try again.";
  return "The request couldn't be completed.";
}

/** Human message for rate limits including the wait time when known. */
export function rateLimitMessage(err: ApiClientError): string {
  if (err.retryAfterSeconds) {
    const s = err.retryAfterSeconds;
    return `You're doing that too often. Try again in ${s < 60 ? `${s} seconds` : `${Math.ceil(s / 60)} minutes`}.`;
  }
  return err.message;
}
