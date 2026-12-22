import type { Metadata } from "next";
import { SeoManager } from "@/components/admin/content/seo-manager";
import { safeLoad } from "@/components/admin/load";
import { Forbidden, LoadError, PageHeader } from "@/components/admin/ui";
import { requireAdminPage } from "@/server/security/admin-page";
import { seoOverview } from "@/server/services/admin/seo";

export const metadata: Metadata = { title: "SEO" };

export default async function SeoPage() {
  const ctx = await requireAdminPage("content.write");
  if (!ctx.allowed) return <Forbidden need="content.write" />;
  const data = await safeLoad("seo", () => seoOverview(ctx));
  return (
    <>
      <PageHeader crumbs={[{ label: "Content" }, { label: "SEO" }]} title="SEO" description="Site-wide defaults and an overview of what's hidden from search engines. Per-item overrides live in each editor." />
      {data ? <SeoManager data={data} /> : <LoadError what="SEO settings" />}
    </>
  );
}
