/**
 * Client-side session teardown and cross-tab auth sync.
 *
 * `logoutCleanup()` — call after the server confirmed logout (and also on a
 * 401 "session ended" from the admin API):
 *   1. wipes every in-memory credential (MemoryToken registry: CSRF, OAuth…)
 *   2. runs registered admin cache clearers (React Query-like caches, stores)
 *   3. removes per-tab admin sessionStorage keys (bv:admin:*)
 *   4. broadcasts { type: "logout" } on BroadcastChannel("bv-auth") so other
 *      admin tabs redirect to /admin/login
 * It deliberately does NOT touch localStorage player data (favorites, history,
 * saves) — those belong to the anonymous visitor, not the admin session. For
 * the same reason the server should send `Clear-Site-Data: "cache"` on logout,
 * never "storage" (see docs/security/FRONTEND.md).
 *
 * `installAdminAuthSync()` — mounted on every admin page (via
 * <AdminAuthSync/> in src/components/admin/secure): listens on "bv-auth" and
 * reloads bfcache-restored admin pages (`pageshow` with `persisted`), so a
 * signed-out session can't be revived with the Back button.
 */
import { clearAllMemoryTokens } from "./memory-token";
import { safeNavigate, safeReload } from "./safe-navigation";
import { clearSessionKeys } from "@/lib/client/storage";

export const AUTH_CHANNEL = "bv-auth";
export const ADMIN_LOGIN_PATH = "/admin/login";

export type AuthBroadcast = { type: "logout"; at: number } | { type: "session-rotated"; at: number };

const cacheClearers = new Set<() => void>();

/** Register a function that drops admin-only client caches. Returns an unregister function. */
export function registerAdminCacheClearer(fn: () => void): () => void {
  cacheClearers.add(fn);
  return () => {
    cacheClearers.delete(fn);
  };
}

/** Strict validation of a message received on the auth channel. */
export function parseAuthBroadcast(data: unknown): AuthBroadcast | null {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const proto: unknown = Object.getPrototypeOf(data);
  if (proto !== Object.prototype && proto !== null) return null;
  const d = data as Record<string, unknown>;
  const keys = Object.keys(d);
  if (keys.length !== 2 || typeof d.at !== "number" || !Number.isFinite(d.at)) return null;
  if (d.type === "logout" || d.type === "session-rotated") return { type: d.type, at: d.at };
  return null;
}

function openChannel(): BroadcastChannel | null {
  try {
    return typeof BroadcastChannel === "function" ? new BroadcastChannel(AUTH_CHANNEL) : null;
  } catch {
    return null;
  }
}

export interface LogoutCleanupOptions {
  /** Tell other tabs (default true). Set false when reacting to a broadcast. */
  broadcast?: boolean;
  /** Navigate here afterwards (internal path only). Omit to let the caller route. */
  redirectTo?: string;
}

export function logoutCleanup(opts: LogoutCleanupOptions = {}): void {
  clearAllMemoryTokens();
  for (const fn of cacheClearers) {
    try {
      fn();
    } catch {
      /* one failing cache must not stop the rest */
    }
  }
  clearSessionKeys();
  if (opts.broadcast !== false) {
    const ch = openChannel();
    if (ch) {
      try {
        ch.postMessage({ type: "logout", at: Date.now() } satisfies AuthBroadcast);
      } finally {
        ch.close();
      }
    }
  }
  if (opts.redirectTo) safeNavigate(opts.redirectTo, { replace: true });
}

export interface AdminAuthSyncOptions {
  loginPath?: string;
  /** Called instead of the default redirect (tests). */
  onLogout?: () => void;
}

/** Install the cross-tab logout listener and bfcache guard. Returns an uninstall function. */
export function installAdminAuthSync(opts: AdminAuthSyncOptions = {}): () => void {
  if (typeof window === "undefined") return () => {};
  const loginPath = opts.loginPath ?? ADMIN_LOGIN_PATH;
  const ch = openChannel();
  const onMessage = (e: MessageEvent) => {
    const msg = parseAuthBroadcast(e.data);
    if (msg?.type !== "logout") return;
    logoutCleanup({ broadcast: false });
    if (opts.onLogout) opts.onLogout();
    else safeNavigate(loginPath, { replace: true });
  };
  const onPageShow = (e: PageTransitionEvent) => {
    // Restored from the back/forward cache: the session may be gone. Re-render from the server.
    if (e.persisted) safeReload();
  };
  ch?.addEventListener("message", onMessage);
  window.addEventListener("pageshow", onPageShow);
  return () => {
    ch?.removeEventListener("message", onMessage);
    ch?.close();
    window.removeEventListener("pageshow", onPageShow);
  };
}
