import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isPrivileged, type Permission } from "@/server/models/types";
import { checkAll, recordJitUse } from "./jit";
import { readSession, type AdminContext } from "./session";

export const MFA_SETUP_PATH = "/admin/setup-mfa";
export const ELEVATE_PATH = "/admin/elevate";

function currentAdminPath(raw: string | null): string {
  const path = raw ?? "";
  return path.startsWith("/admin/") && !path.startsWith("//") && !/[\\\s]/.test(path) ? path.slice(0, 300) : "/admin/dashboard";
}

/**
 * For admin Server Components (pages/layouts). Redirects to login when there
 * is no valid session, to the mandatory MFA enrollment page for restricted
 * sessions, and to the elevation page when the page needs a privileged
 * permission the role grants but the session hasn't elevated. Renders a 403
 * notice (via `allowed`) when the role lacks the permission entirely.
 * Data must still be loaded through services that receive the context.
 */
export async function requireAdminPage(
  perm?: Permission | Permission[],
  opts: { allowMfaEnrollment?: boolean } = {},
): Promise<AdminContext & { allowed: boolean }> {
  const ctx = await readSession();
  const h = await headers();
  const path = currentAdminPath(h.get("x-bv-path"));
  if (!ctx) {
    // Return to the requested admin page after sign-in (validated again on the login page).
    const next = path !== "/admin/dashboard" && !path.startsWith("/admin/login") ? `?next=${encodeURIComponent(path)}` : "";
    redirect(`/admin/login${next}`);
  }
  if (ctx.mfaEnrollmentRequired && !opts.allowMfaEnrollment) redirect(MFA_SETUP_PATH);
  const list = perm ? (Array.isArray(perm) ? perm : [perm]) : [];
  const check = checkAll({ grants: ctx.grants, effective: ctx.permissions }, list);
  if (!check.ok && check.reason === "elevation_required") {
    redirect(`${ELEVATE_PATH}?perm=${encodeURIComponent(check.permission)}&next=${encodeURIComponent(path)}`);
  }
  if (check.ok && list.some(isPrivileged)) await recordJitUse(ctx, list, path, { method: "PAGE" });
  return { ...ctx, allowed: check.ok };
}
