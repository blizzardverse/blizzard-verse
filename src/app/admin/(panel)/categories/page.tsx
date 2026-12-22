import type { Metadata } from "next";
import { safeLoad } from "@/components/admin/load";
import { CategoriesManager } from "@/components/admin/taxonomy/categories-manager";
import { Forbidden, LoadError, PageHeader } from "@/components/admin/ui";
import { requireAdminPage } from "@/server/security/admin-page";
import { listCategoriesAdmin } from "@/server/services/admin/categories";

export const metadata: Metadata = { title: "Categories" };

export default async function CategoriesPage() {
  const ctx = await requireAdminPage("taxonomy.write");
  if (!ctx.allowed) return <Forbidden need="taxonomy.write" />;
  const items = await safeLoad("categories", () => listCategoriesAdmin(ctx));
  return (
    <>
      <PageHeader crumbs={[{ label: "Catalog" }, { label: "Categories" }]} title="Categories" description="Top-level groups for browsing. Order here is the order on the site." />
      {items ? <CategoriesManager items={items} /> : <LoadError what="categories" />}
    </>
  );
}
