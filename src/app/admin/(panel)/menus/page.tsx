import type { Metadata } from "next";
import { MenusEditor } from "@/components/admin/content/menus-editor";
import { safeLoad } from "@/components/admin/load";
import { Forbidden, LoadError, PageHeader } from "@/components/admin/ui";
import { requireAdminPage } from "@/server/security/admin-page";
import { listMenusAdmin } from "@/server/services/admin/menus";

export const metadata: Metadata = { title: "Menus" };

export default async function MenusPage() {
  const ctx = await requireAdminPage("content.write");
  if (!ctx.allowed) return <Forbidden need="content.write" />;
  const menus = await safeLoad("menus", () => listMenusAdmin(ctx));
  return (
    <>
      <PageHeader crumbs={[{ label: "Content" }, { label: "Menus" }]} title="Menus" description="Header and footer links. Only internal paths and https:// URLs are accepted." />
      {menus ? <MenusEditor menus={menus} /> : <LoadError what="menus" />}
    </>
  );
}
