"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ApiClientError, apiFetch, type ApiFetchInit } from "@/lib/client/api";
import { tryJsonParse } from "@/lib/security/json";
import { logoutCleanup } from "@/lib/security/logout";
import { MemoryToken } from "@/lib/security/memory-token";
import { safeNavigate } from "@/lib/security/safe-navigation";
import type { Permission } from "@/server/models/types";
import type { AdminViewer } from "@/server/services/admin/dto";

/** Header the server uses to hand out a rotated CSRF token (session rotation every 10 min). */
export const CSRF_HEADER = "x-csrf-token";
/** Window event fired when an admin API answers 403 {elevation:"required"}; the elevation dialog listens. */
export const ELEVATION_REQUIRED_EVENT = "bv:elevation-required";
export interface ElevationRequiredDetail {
  permission: string | null;
}

interface AdminSessionValue {
  /** Current CSRF token (memory only — never in Web Storage or a JS-readable cookie). */
  csrfToken: string;
  getCsrfToken: () => string;
  viewer: AdminViewer;
  /** Switch to a rotated CSRF token (rotation header, password change). */
  setCsrfToken: (token: string) => void;
}

const Ctx = createContext<AdminSessionValue | null>(null);
const CSRF_TTL_MS = 8 * 60 * 60 * 1000;

/**
 * Rendered by the admin panel layout with the session's CSRF token. The token
 * lives in a MemoryToken (cleared by logoutCleanup) and rotates: the server
 * sends a new one in `x-csrf-token` every 10 minutes. The latest of the
 * server-rendered and client-rotated values wins.
 */
export function AdminSessionProvider({ csrfToken, viewer, children }: { csrfToken: string; viewer: AdminViewer; children: ReactNode }) {
  const [mem] = useState(() => new MemoryToken({ label: "admin-csrf", defaultTtlMs: CSRF_TTL_MS }));
  const [state, setState] = useState({ server: csrfToken, token: csrfToken });
  let current = state;
  if (state.server !== csrfToken) {
    // A new server render (router.refresh / navigation) carries the authoritative token.
    current = { server: csrfToken, token: csrfToken };
    setState(current);
  }
  const token = current.token;
  useEffect(() => {
    mem.set(token, CSRF_TTL_MS);
  }, [mem, token]);
  useEffect(() => () => mem.dispose(), [mem]);
  const getCsrfToken = useCallback(() => mem.get() ?? token, [mem, token]);
  const setCsrfToken = useCallback(
    (t: string) => {
      if (!t) return;
      mem.set(t, CSRF_TTL_MS);
      setState((s) => (s.token === t ? s : { ...s, token: t }));
    },
    [mem],
  );
  const value = useMemo(() => ({ csrfToken: token, getCsrfToken, viewer, setCsrfToken }), [token, getCsrfToken, viewer, setCsrfToken]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAdminSession(): AdminSessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAdminSession must be used inside AdminSessionProvider");
  return v;
}

/** UI visibility: whether the role grants a permission (privileged ones still need elevation; the API enforces). */
export function useCan(): (p: Permission) => boolean {
  const { viewer } = useAdminSession();
  return (p) => viewer.permissions.includes(p);
}

export interface AdminApi {
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
  put<T>(path: string, body?: unknown): Promise<T>;
  patch<T>(path: string, body?: unknown): Promise<T>;
  del<T>(path: string, body?: unknown): Promise<T>;
  upload<T>(path: string, form: FormData, onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<T>;
}

/** Reacts to security-relevant API errors: elevation dialog, MFA enrollment gate, ended session. */
export function handleAdminApiError(err: unknown): void {
  if (!(err instanceof ApiClientError) || typeof window === "undefined") return;
  if (err.status === 403 && err.fields.elevation === "required") {
    window.dispatchEvent(new CustomEvent<ElevationRequiredDetail>(ELEVATION_REQUIRED_EVENT, { detail: { permission: err.fields.permission ?? null } }));
  } else if (err.status === 403 && err.fields.mfa === "enrollment_required") {
    safeNavigate("/admin/setup-mfa", { replace: true });
  } else if (err.status === 401) {
    logoutCleanup({ broadcast: false });
  }
}

/**
 * Admin JSON fetch: like apiFetch, plus `x-csrf-token` on every request and
 * pick-up of a rotated CSRF token from the response header.
 */
export async function adminFetch<T>(path: string, init: ApiFetchInit, csrf: () => string, onRotate: (t: string) => void): Promise<T> {
  const { json, timeoutMs = 30_000, headers, signal, ...rest } = init;
  const h = new Headers(headers);
  h.set("accept", "application/json");
  h.set(CSRF_HEADER, csrf());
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
    res = await fetch(path, { ...rest, headers: h, body, signal: ctrl.signal, credentials: "same-origin" });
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
  const rotated = res.headers.get(CSRF_HEADER);
  if (rotated) onRotate(rotated);
  const data = tryJsonParse(await res.text());
  if (!res.ok) {
    const retry = Number(res.headers.get("retry-after"));
    const retryAfter = Number.isFinite(retry) && retry > 0 ? retry : null;
    const e = typeof data === "object" && data !== null && "error" in data ? (data as { error: { code?: unknown; message?: unknown; fields?: unknown } }).error : null;
    const fields = e && typeof e.fields === "object" && e.fields !== null ? (e.fields as Record<string, string>) : {};
    const err = new ApiClientError(
      res.status,
      typeof e?.code === "string" ? e.code : res.status === 429 ? "rate_limited" : "http_error",
      typeof e?.message === "string" ? e.message : res.status === 429 ? "Too many requests. Please wait a moment and try again." : res.status >= 500 ? "Something went wrong on our side. Please try again." : "The request couldn't be completed.",
      fields,
      retryAfter,
    );
    handleAdminApiError(err);
    throw err;
  }
  return data as T;
}

/** Admin fetch helper: JSON + `x-csrf-token` on every request; follows CSRF rotation. */
export function useAdminApi(): AdminApi {
  const { getCsrfToken, setCsrfToken } = useAdminSession();
  return useMemo<AdminApi>(() => {
    const send = <T,>(method: string, path: string, body?: unknown) => adminFetch<T>(path, { method, ...(body === undefined ? {} : { json: body }) }, getCsrfToken, setCsrfToken);
    return {
      get: (p) => adminFetch(p, {}, getCsrfToken, setCsrfToken),
      post: (p, b) => send("POST", p, b ?? {}),
      put: (p, b) => send("PUT", p, b ?? {}),
      patch: (p, b) => send("PATCH", p, b ?? {}),
      del: (p, b) => send("DELETE", p, b),
      upload: <T,>(p: string, form: FormData, onProgress?: (fraction: number) => void, signal?: AbortSignal) =>
        xhrUpload<T>(p, form, getCsrfToken(), onProgress, signal, setCsrfToken).catch((err: unknown): never => {
          handleAdminApiError(err);
          throw err;
        }),
    };
  }, [getCsrfToken, setCsrfToken]);
}

/**
 * Multipart upload with real progress (fetch can't report upload progress).
 * Resolves with parsed JSON, rejects with ApiClientError like apiFetch.
 */
export function xhrUpload<T>(path: string, form: FormData, csrfToken: string, onProgress?: (fraction: number) => void, signal?: AbortSignal, onRotate?: (t: string) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", path);
    xhr.setRequestHeader(CSRF_HEADER, csrfToken);
    xhr.setRequestHeader("accept", "application/json");
    xhr.withCredentials = true;
    xhr.responseType = "text";
    xhr.timeout = 10 * 60 * 1000;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    xhr.upload.onload = () => onProgress?.(1);
    xhr.onerror = () => reject(new ApiClientError(0, "network_error", "Upload failed: couldn't reach the server."));
    xhr.ontimeout = () => reject(new ApiClientError(0, "timeout", "Upload timed out."));
    xhr.onabort = () => reject(new DOMException("Aborted", "AbortError"));
    xhr.onload = () => {
      const rotated = xhr.getResponseHeader(CSRF_HEADER);
      if (rotated && onRotate) onRotate(rotated);
      const data = tryJsonParse(xhr.responseText);
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data as T);
        return;
      }
      const retry = Number(xhr.getResponseHeader("retry-after"));
      const err = typeof data === "object" && data !== null && "error" in data ? (data as { error: { code?: string; message?: string; fields?: Record<string, string> } }).error : null;
      reject(
        new ApiClientError(
          xhr.status,
          err?.code ?? (xhr.status === 413 ? "payload_too_large" : "http_error"),
          err?.message ?? (xhr.status === 413 ? "The file is too large." : "Upload failed."),
          err?.fields ?? {},
          Number.isFinite(retry) && retry > 0 ? retry : null,
        ),
      );
    };
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}

/** Human message from any thrown error (ApiClientError aware). */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiClientError) {
    if (err.status === 429 && err.retryAfterSeconds) {
      const s = err.retryAfterSeconds;
      return `Too many requests. Try again in ${s < 60 ? `${s} seconds` : `${Math.ceil(s / 60)} minutes`}.`;
    }
    if (err.status === 401) return "Your session ended. Sign in again to continue.";
    return err.message;
  }
  if (err instanceof Error && err.name === "AbortError") return "Cancelled.";
  return "Something went wrong. Please try again.";
}

export function fieldErrors(err: unknown): Record<string, string> {
  return err instanceof ApiClientError ? err.fields : {};
}

/** Re-exported for admin components that call public endpoints without CSRF. */
export { apiFetch };
