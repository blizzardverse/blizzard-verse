import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminSessionProvider } from "@/components/admin/admin-session";
import { SetupMfaGate } from "@/components/admin/auth/setup-mfa-gate";
import { AdminAuthSync } from "@/components/admin/secure";
import { requireAdminPage } from "@/server/security/admin-page";
import type { AdminViewer } from "@/server/services/admin/dto";

export const metadata: Metadata = { title: "Set up two-step verification" };

/** Mandatory enrollment page for restricted sessions (MFA required by policy, not yet enabled). */
export default async function SetupMfaPage() {
  const ctx = await requireAdminPage(undefined, { allowMfaEnrollment: true });
  if (!ctx.mfaEnrollmentRequired) redirect("/admin/dashboard");
  // Restricted session: no permissions are exposed to the client here.
  const viewer: AdminViewer = {
    id: ctx.user._id.toHexString(),
    name: ctx.user.name,
    email: ctx.user.email,
    isOwner: false,
    permissions: [],
    effective: [],
    elevatable: [],
    elevation: null,
    jit: { maxMinutes: 30, requireApproval: false },
    mfaEnabled: false,
    lockdown: { enabled: false, reason: null },
  };
  return (
    <AdminSessionProvider csrfToken={ctx.session.csrfToken} viewer={viewer}>
      <AdminAuthSync />
      <SetupMfaGate name={ctx.user.name} />
    </AdminSessionProvider>
  );
}
