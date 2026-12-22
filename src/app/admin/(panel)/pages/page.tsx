import type { Metadata } from "next";
import { PagesEditor } from "@/components/admin/content/pages-editor";
import { safeLoad } from "@/components/admin/load";
import { Forbidden, LoadError, PageHeader } from "@/components/admin/ui";
import { requireAdminPage } from "@/server/security/admin-page";
import { listPagesAdmin } from "@/server/services/admin/pages";

export const metadata: Metadata = { title: "Pages" };

export default async function PagesPage() {
  const ctx = await requireAdminPage("content.write");
  if (!ctx.allowed) return <Forbidden need="content.write" />;
  const items = await safeLoad("pages", () => listPagesAdmin(ctx));
  return (
    <>
      <PageHeader crumbs={[{ label: "Content" }, { label: "Pages" }]} title="Pages" description="Static pages such as About, Contact, Privacy and Terms, written in Markdown." />
      {items ? <PagesEditor items={items} /> : <LoadError what="pages" />}
    </>
  );
}
