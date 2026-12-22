import { ToastProvider } from "@/components/ui/toast";
import { AdminSessionProvider } from "@/components/admin/admin-session";
import { ElevationProvider } from "@/components/admin/jit/elevation";
import { visibleNav } from "@/components/admin/nav";
import { AdminAuthSync } from "@/components/admin/secure";
import { AdminShell } from "@/components/admin/shell";
import { isPrivileged, type PrivilegedPermission } from "@/server/models/types";
import { requireAdminPage } from "@/server/security/admin-page";
import { isLockdown } from "@/server/security/detection";
import { clampMaxMinutes, elevatablePermissions } from "@/server/security/jit/rules";
import type { AdminViewer } from "@/server/services/admin/dto";
import { getSiteSettings } from "@/server/services/settings";

/**
 * Authenticated admin chrome. Redirects to /admin/login without a valid
 * session and to /admin/setup-mfa for restricted (MFA-enrollment) sessions.
 * Navigation lists sections the role grants (privileged ones open the
 * elevation flow), but every page and API route re-checks permissions.
 * The CSRF token is handed to client components through context (memory only);
 * the admin fetch helper sends it as `x-csrf-token` and follows rotation.
 */
export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireAdminPage();
  const [settings, lockdown] = await Promise.all([getSiteSettings(), isLockdown().catch(() => ({ enabled: false, reason: null }))]);
  const e = ctx.session.elevation;
  const viewer: AdminViewer = {
    id: ctx.user._id.toHexString(),
    name: ctx.user.name,
    email: ctx.user.email,
    isOwner: ctx.user.isOwner,
    permissions: [...ctx.grants],
    effective: [...ctx.permissions],
    elevatable: elevatablePermissions(ctx.grants),
    elevation: e && ctx.elevated.size ? { grantId: e.grantId.toHexString(), permissions: [...ctx.elevated].filter((p): p is PrivilegedPermission => isPrivileged(p)), until: e.until.toISOString() } : null,
    jit: { maxMinutes: clampMaxMinutes(settings.security.jit.maxMinutes), requireApproval: settings.security.jit.requireApproval },
    mfaEnabled: Boolean(ctx.user.mfa?.enabled),
    lockdown: { enabled: lockdown.enabled, reason: lockdown.reason },
  };
  return (
    <AdminSessionProvider csrfToken={ctx.session.csrfToken} viewer={viewer}>
      <ToastProvider>
        <AdminAuthSync />
        <ElevationProvider>
          <AdminShell nav={visibleNav(ctx.grants)}>{children}</AdminShell>
        </ElevationProvider>
      </ToastProvider>
    </AdminSessionProvider>
  );
}
