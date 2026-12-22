import type { Metadata } from "next";
import { ObjectId } from "mongodb";
import { HomepageBuilder } from "@/components/admin/content/homepage-builder";
import { safeLoad } from "@/components/admin/load";
import { Forbidden, LoadError, PageHeader } from "@/components/admin/ui";
import { requireAdminPage } from "@/server/security/admin-page";
import { bannerOptions } from "@/server/services/admin/banners";
import { collectionOptions } from "@/server/services/admin/collections";
import { listHomepageVersions } from "@/server/services/admin/homepage";
import { gameRefsByIds } from "@/server/services/admin/lookup";

export const metadata: Metadata = { title: "Homepage" };

export default async function HomepagePage() {
  const ctx = await requireAdminPage("content.write");
  if (!ctx.allowed) return <Forbidden need="content.write" />;
  const data = await safeLoad("homepage", async () => {
    const [versions, collections, banners] = await Promise.all([
      listHomepageVersions(ctx),
      ctx.permissions.has("taxonomy.write") || ctx.permissions.has("content.write") ? collectionOptions(ctx) : Promise.resolve([]),
      bannerOptions(ctx),
    ]);
    const ids = [...new Set(versions.flatMap((v) => v.sections.flatMap((s) => s.gameIds)))].slice(0, 200).map((id) => new ObjectId(id));
    return { versions, collections, banners, gameRefs: await gameRefsByIds(ids) };
  });
  return (
    <>
      <PageHeader
        crumbs={[{ label: "Content" }, { label: "Homepage" }]}
        title="Homepage builder"
        description="Arrange homepage sections, save a draft, preview it on the real homepage, then publish now or on a schedule. Every version is kept for rollback."
      />
      {data ? <HomepageBuilder {...data} /> : <LoadError what="the homepage configuration" />}
    </>
  );
}
