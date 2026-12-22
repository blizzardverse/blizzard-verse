import type { Metadata } from "next";
import { MediaLibrary } from "@/components/admin/content/media-library";
import { safeLoad } from "@/components/admin/load";
import { Forbidden, LoadError, PageHeader } from "@/components/admin/ui";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { buttonClasses } from "@/components/ui/button";
import { requireAdminPage } from "@/server/security/admin-page";
import { listMedia } from "@/server/services/admin/media";

export const metadata: Metadata = { title: "Media" };

export default async function MediaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireAdminPage("content.write");
  if (!ctx.allowed) return <Forbidden need="content.write" />;
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 80) : "";
  const page = typeof sp.page === "string" ? sp.page : "1";
  const data = await safeLoad("media", () => listMedia(ctx, { q, page, pageSize: "36" }));
  return (
    <>
      <PageHeader crumbs={[{ label: "Content" }, { label: "Media" }]} title="Media library" description="Every uploaded image. Images in use can't be deleted until they're replaced." />
      <form method="get" role="search" className="mb-4 flex max-w-md gap-2">
        <label htmlFor="media-q" className="sr-only">Search by alt text</label>
        <Input id="media-q" name="q" defaultValue={q} placeholder="Search alt text…" />
        <button type="submit" className={buttonClasses("secondary", "md")}>Search</button>
      </form>
      {data ? (
        <>
          <MediaLibrary items={data.items} canManage />
          <Pagination className="mt-5" page={data.page} totalPages={data.totalPages} hrefFor={(p) => `/admin/media?${new URLSearchParams({ ...(q ? { q } : {}), page: String(p) })}`} />
        </>
      ) : (
        <LoadError what="the media library" />
      )}
    </>
  );
}
