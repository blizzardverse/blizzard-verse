import type { Metadata } from "next";
import { ElevateGate } from "@/components/admin/jit/elevate-gate";
import { Forbidden } from "@/components/admin/ui";
import { safeRedirectPath } from "@/lib/security/safe-navigation";
import { PRIVILEGED_PERMISSIONS, type PrivilegedPermission } from "@/server/models/types";
import { requireAdminPage } from "@/server/security/admin-page";

export const metadata: Metadata = { title: "Elevated access required" };

function isPrivilegedParam(v: unknown): v is PrivilegedPermission {
  return typeof v === "string" && (PRIVILEGED_PERMISSIONS as readonly string[]).includes(v);
}

/** Target of requireAdminPage() redirects when a page needs a privileged permission that isn't elevated. */
export default async function ElevatePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireAdminPage();
  const sp = await searchParams;
  const perm = sp.perm;
  if (!isPrivilegedParam(perm) || !ctx.grants.has(perm)) return <Forbidden />;
  const rawNext = typeof sp.next === "string" ? sp.next : "";
  const next = safeRedirectPath(rawNext.startsWith("/admin/") ? rawNext : null, "/admin/dashboard");
  return <ElevateGate permission={perm} next={next} />;
}
