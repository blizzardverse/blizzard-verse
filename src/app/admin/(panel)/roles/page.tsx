import type { Metadata } from "next";
import { safeLoad } from "@/components/admin/load";
import { RolesManager } from "@/components/admin/system/roles-manager";
import { Forbidden, LoadError, PageHeader } from "@/components/admin/ui";
import { requireAdminPage } from "@/server/security/admin-page";
import { listRoles } from "@/server/services/admin/roles";

export const metadata: Metadata = { title: "Roles" };

export default async function RolesPage() {
  const ctx = await requireAdminPage("users.manage");
  if (!ctx.allowed) return <Forbidden need="users.manage" />;
  const roles = await safeLoad("roles", () => listRoles(ctx));
  return (
    <>
      <PageHeader crumbs={[{ label: "System" }, { label: "Roles" }]} title="Roles" description="Bundles of permissions. System roles are fixed; custom roles can't grant permissions you don't have." />
      {roles ? <RolesManager roles={roles} viewerRoleKey={ctx.role?.key ?? null} /> : <LoadError what="roles" />}
    </>
  );
}
