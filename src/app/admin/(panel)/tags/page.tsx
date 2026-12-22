import type { Metadata } from "next";
import { safeLoad } from "@/components/admin/load";
import { TagsManager } from "@/components/admin/taxonomy/tags-manager";
import { Forbidden, LoadError, PageHeader } from "@/components/admin/ui";
import { requireAdminPage } from "@/server/security/admin-page";
import { listTagsAdmin } from "@/server/services/admin/tags";

export const metadata: Metadata = { title: "Tags" };

export default async function TagsPage() {
  const ctx = await requireAdminPage("taxonomy.write");
  if (!ctx.allowed) return <Forbidden need="taxonomy.write" />;
  const items = await safeLoad("tags", () => listTagsAdmin(ctx));
  return (
    <>
      <PageHeader crumbs={[{ label: "Catalog" }, { label: "Tags" }]} title="Tags" description="Descriptive labels used for filters, search and related games. Deleting a tag removes it from every game." />
      {items ? <TagsManager items={items} /> : <LoadError what="tags" />}
    </>
  );
}
