import type { Metadata } from "next";
import { BannersManager } from "@/components/admin/content/banners-manager";
import { safeLoad } from "@/components/admin/load";
import { Forbidden, LoadError, PageHeader } from "@/components/admin/ui";
import { requireAdminPage } from "@/server/security/admin-page";
import { listBannersAdmin } from "@/server/services/admin/banners";

export const metadata: Metadata = { title: "Banners" };

export default async function BannersPage() {
  const ctx = await requireAdminPage("content.write");
  if (!ctx.allowed) return <Forbidden need="content.write" />;
  const items = await safeLoad("banners", () => listBannersAdmin(ctx));
  return (
    <>
      <PageHeader crumbs={[{ label: "Content" }, { label: "Banners" }]} title="Banners" description="Announcements and promotions with optional start/end times." />
      {items ? <BannersManager items={items} /> : <LoadError what="banners" />}
    </>
  );
}
