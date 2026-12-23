import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { env } from "@/config/env";
import { SafeJsonError, safeJsonParse } from "@/lib/security/json";
import { refreshPublicSite } from "@/server/http/refresh";
import { ApiError, errorResponse } from "./errors";
import type { ObjectId } from "mongodb";
import { readSession, rotateSession, type AdminContext } from "@/server/security/session";
import { csrfMatches, needsRotation } from "@/server/security/session-rules";
import { assertPermissions, recordJitUse } from "@/server/security/jit";
import { assertNotBlocked, isLockdown, recordSecurityEvent } from "@/server/security/detection";
import { isPrivileged, type Permission } from "@/server/models/types";
import { safeEqual, anonHash } from "@/server/security/crypto";
import { clientIp } from "@/server/security/ip";
import { enforce } from "@/server/security/rate-limit";

/**
 * Route handler wrappers. EVERY route handler in src/app/api must use one of:
 *   publicRoute(...)  — no auth; safe fields only; caller applies rate limits
 *   adminRoute(perm, ...) — session + permission + CSRF/origin on mutations
 * Both catch errors and return the typed { error } body without internals.
 */

export interface RequestMeta {
  ip: string;
  ipHash: string;
  userAgent: string;
}

export function requestMeta(req: NextRequest): RequestMeta {
  const ip = clientIp(req.headers);
  return { ip, ipHash: anonHash(`ip:${ip}`), userAgent: (req.headers.get("user-agent") ?? "").slice(0, 300) };
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Reject cross-site state-changing requests: Origin (or Referer) must be our APP_URL. */
export function assertSameOrigin(req: NextRequest): void {
  if (!MUTATING.has(req.method)) return;
  const expected = new URL(env().APP_URL).origin;
  const origin = req.headers.get("origin");
  if (origin) {
    if (origin !== expected) throw new ApiError("csrf_failed", "Cross-site request rejected.");
    return;
  }
  const referer = req.headers.get("referer");
  if (!referer) throw new ApiError("csrf_failed", "Missing request origin.");
  try {
    if (new URL(referer).origin !== expected) throw new ApiError("csrf_failed", "Cross-site request rejected.");
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError("csrf_failed", "Invalid request origin.");
  }
}

/** Read and size-limit a JSON body, then validate with Zod (unknown keys stripped). */
export async function readJson<T extends z.ZodType>(req: NextRequest, schema: T, maxBytes = 64 * 1024): Promise<z.infer<T>> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) throw new ApiError("unsupported_media_type", "Expected application/json.");
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new ApiError("payload_too_large", "Request body is too large.");
  const text = await req.text();
  if (Buffer.byteLength(text) > maxBytes) throw new ApiError("payload_too_large", "Request body is too large.");
  let data: unknown;
  try {
    // Prototype-pollution safe (drops __proto__/constructor/prototype keys), depth-capped.
    data = safeJsonParse(text, { maxBytes, maxDepth: 32 });
  } catch (e) {
    if (e instanceof SafeJsonError && e.reason === "too_large") throw new ApiError("payload_too_large", "Request body is too large.");
    throw new ApiError("bad_request", "Malformed JSON.");
  }
  return schema.parse(data);
}

export function parseQuery<T extends z.ZodType>(req: NextRequest, schema: T): z.infer<T> {
  const obj: Record<string, string> = {};
  for (const [k, v] of req.nextUrl.searchParams) if (!(k in obj)) obj[k] = v;
  return schema.parse(obj);
}

type Ctx<P> = { params: Promise<P> };

/** True when a Zod error mentions `$`-prefixed keys (NoSQL operator injection attempt). */
export function mentionsOperatorKeys(err: z.ZodError): boolean {
  for (const issue of err.issues) {
    if (issue.path.some((p) => typeof p === "string" && p.startsWith("$"))) return true;
    if (issue.code === "unrecognized_keys" && issue.keys.some((k) => k.startsWith("$"))) return true;
  }
  return false;
}

/** Reports security-relevant failures to the detection engine (fire-and-forget). */
function reportFailure(err: unknown, info: { ipHash: string; actorId?: ObjectId | null; route: string; method: string; admin: boolean }): void {
  const meta = { route: info.route.slice(0, 200), method: info.method };
  const base = { ipHash: info.ipHash, actorId: info.actorId ?? null };
  if (err instanceof ApiError) {
    if (err.code === "unauthorized" && info.admin) void recordSecurityEvent({ type: "authn.missing", ...base, meta });
    else if (err.code === "forbidden" && info.admin)
      void recordSecurityEvent({ type: "authz.denied", ...base, meta: { ...meta, elevation: err.fields?.elevation ?? null, permission: err.fields?.permission ?? null, lockdown: err.fields?.lockdown ?? null, mfa: err.fields?.mfa ?? null } });
    else if (err.code === "csrf_failed" && info.route !== "/api/csp-report") void recordSecurityEvent({ type: "csrf.failed", ...base, meta });
    else if (err.code === "rate_limited") void recordSecurityEvent({ type: "ratelimit.exceeded", ...base, meta });
  } else if (err instanceof z.ZodError && mentionsOperatorKeys(err)) {
    void recordSecurityEvent({ type: "input.rejected", severity: "medium", ...base, meta });
  }
}

export function publicRoute<P = Record<string, string>>(
  fn: (req: NextRequest, meta: RequestMeta, params: P) => Promise<Response>,
) {
  return async (req: NextRequest, ctx: Ctx<P>): Promise<Response> => {
    const meta = requestMeta(req);
    try {
      await assertNotBlocked(meta.ipHash);
      // Public mutations are also same-origin only (they use the anon cookie).
      assertSameOrigin(req);
      return await fn(req, meta, await ctx.params);
    } catch (err) {
      reportFailure(err, { ipHash: meta.ipHash, route: req.nextUrl.pathname, method: req.method, admin: false });
      return errorResponse(err);
    }
  };
}

export interface AdminRequestContext extends AdminContext {
  meta: RequestMeta;
}

export function hasPermission(ctx: AdminContext, perm: Permission | Permission[]): boolean {
  const list = Array.isArray(perm) ? perm : [perm];
  return list.every((p) => ctx.permissions.has(p));
}

/** Admin APIs a restricted (MFA-enrollment-pending) session may still call. */
export function allowedDuringMfaEnrollment(pathname: string): boolean {
  return pathname.startsWith("/api/auth/mfa/") || pathname === "/api/auth/session" || pathname === "/api/auth/logout";
}

/** Mutations allowed during lockdown without security.manage: elevating (to obtain it) and own-account auth flows. */
export function allowedDuringLockdown(pathname: string): boolean {
  return pathname.startsWith("/api/admin/jit/") || pathname === "/api/admin/jit" || pathname.startsWith("/api/auth/");
}

export const CSRF_HEADER = "x-csrf-token";

/**
 * Admin API wrapper (deny by default):
 *  1. IP block list (detection engine), valid session (rotation grace + UA binding in readSession)
 *  2. same-origin + CSRF token header on mutations, mutation rate limit
 *  3. MFA enrollment gate, lockdown (mutations need elevated security.manage)
 *  4. permission check — privileged permissions need an active JIT elevation
 *  5. session token + CSRF rotation every 10 min (new CSRF returned in `x-csrf-token`)
 *  6. `jit.used` audit for privileged routes; security events for 401/403/CSRF/429
 */
export function adminRoute<P = Record<string, string>>(
  perm: Permission | Permission[] | null,
  fn: (req: NextRequest, ctx: AdminRequestContext, params: P) => Promise<Response>,
) {
  return async (req: NextRequest, rctx: Ctx<P>): Promise<Response> => {
    const meta = requestMeta(req);
    const path = req.nextUrl.pathname;
    let actorId: ObjectId | null = null;
    let rotatedCsrf: string | null = null;
    const finish = (res: Response): Response => {
      res.headers.set("Cache-Control", "private, no-store");
      if (rotatedCsrf && !res.headers.has(CSRF_HEADER)) res.headers.set(CSRF_HEADER, rotatedCsrf);
      return res;
    };
    try {
      await assertNotBlocked(meta.ipHash);
      const session = await readSession();
      if (!session) throw new ApiError("unauthorized", "Please sign in.");
      actorId = session.user._id;
      const mutating = MUTATING.has(req.method);
      if (mutating) {
        assertSameOrigin(req);
        const header = req.headers.get(CSRF_HEADER) ?? "";
        if (!csrfMatches(header, session.session, Date.now(), safeEqual)) throw new ApiError("csrf_failed", "Invalid CSRF token.");
        await enforce("admin.mutation", session.user._id.toHexString());
      }
      if (session.mfaEnrollmentRequired && !allowedDuringMfaEnrollment(path)) {
        throw new ApiError("forbidden", "Set up two-step verification to continue.", { mfa: "enrollment_required" });
      }
      if (mutating && !allowedDuringLockdown(path) && !session.permissions.has("security.manage")) {
        const lock = await isLockdown();
        if (lock.enabled) throw new ApiError("forbidden", "Admin changes are temporarily locked down by a security administrator.", { lockdown: "active" });
      }
      const required: Permission[] = perm ? (Array.isArray(perm) ? perm : [perm]) : [];
      if (required.length) assertPermissions(session, required);

      // Rotate BEFORE the handler so a handler that issues a brand-new session (password change) wins.
      if (needsRotation(session.session, Date.now())) rotatedCsrf = (await rotateSession(session))?.csrfToken ?? null;

      const res = await fn(req, { ...session, meta }, await rctx.params);
      if (mutating && res.status < 400 && path.startsWith("/api/admin/") && !path.startsWith("/api/admin/jit")) refreshPublicSite();
      if (required.some(isPrivileged) && res.status < 400) {
        await recordJitUse(session, required, path, { method: req.method, ip: meta.ip, ipHash: meta.ipHash });
      }
      return finish(res);
    } catch (err) {
      reportFailure(err, { ipHash: meta.ipHash, actorId, route: path, method: req.method, admin: true });
      return finish(errorResponse(err));
    }
  };
}

export function json<T>(data: T, init?: ResponseInit): NextResponse<T> {
  return NextResponse.json(data, init);
}
