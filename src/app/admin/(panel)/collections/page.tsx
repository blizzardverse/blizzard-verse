import type { Metadata } from "next";
import { safeLoad } from "@/components/admin/load";
import { CollectionsManager } from "@/components/admin/taxonomy/collections-manager";
import { Forbidden, LoadError, PageHeader } from "@/components/admin/ui";
import { requireAdminPage } from "@/server/security/admin-page";
import { listCollectionsAdmin } from "@/server/services/admin/collections";

export const metadata: Metadata = { title: "Collections" };

export default async function CollectionsPage() {
  const ctx = await requireAdminPage("taxonomy.write");
  if (!ctx.allowed) return <Forbidden need="taxonomy.write" />;
  const items = await safeLoad("collections", () => listCollectionsAdmin(ctx));
  return (
    <>
      <PageHeader crumbs={[{ label: "Catalog" }, { label: "Collections" }]} title="Collections" description="Curated, ordered game lists. Use them in homepage sections or link to /collections/<slug>." />
      {items ? <CollectionsManager items={items} /> : <LoadError what="collections" />}
    </>
  );
}
