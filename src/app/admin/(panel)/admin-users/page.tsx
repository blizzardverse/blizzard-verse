import type { Metadata } from "next";
import { safeLoad } from "@/components/admin/load";
import { UsersManager } from "@/components/admin/system/users-manager";
import { Forbidden, LoadError, PageHeader } from "@/components/admin/ui";
import { requireAdminPage } from "@/server/security/admin-page";
import { listRoles } from "@/server/services/admin/roles";
import { listAdminUsers } from "@/server/services/admin/users";

export const metadata: Metadata = { title: "Admin users" };

export default async function AdminUsersPage() {
  const ctx = await requireAdminPage("users.manage");
  if (!ctx.allowed) return <Forbidden need="users.manage" />;
  const data = await safeLoad("admin users", async () => ({ users: await listAdminUsers(ctx), roles: await listRoles(ctx) }));
  return (
    <>
      <PageHeader
        crumbs={[{ label: "System" }, { label: "Admin users" }]}
        title="Admin users"
        description="Who can sign in to admin. Role, owner and password changes sign the person out everywhere. You can't change your own role or disable yourself."
      />
      {data ? <UsersManager users={data.users} roles={data.roles} /> : <LoadError what="admin users" />}
    </>
  );
}
