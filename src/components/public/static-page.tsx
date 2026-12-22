import "server-only";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getStaticPage } from "@/server/services/pages/public";
import { getPublicSite } from "@/server/services/settings";
import { Container, PageHeading } from "./container";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { MarkdownContent } from "@/components/ui/markdown";
import { pageMetadata, clampText } from "./seo";
import { formatDate } from "@/lib/format";

/** Metadata for a CMS static page (about, contact, legal). */
export async function staticPageMetadata(slug: string): Promise<Metadata> {
  const [page, site] = await Promise.all([getStaticPage(slug), getPublicSite()]);
  if (!page) return { title: "Page not found", robots: { index: false } };
  return pageMetadata({ title: page.title, description: clampText(page.body) || `${page.title} | ${site.brandName}`, path: `/${slug}`, seo: page.seo, type: "article" });
}

export async function StaticPage({ slug, extra }: { slug: string; extra?: React.ReactNode }) {
  const page = await getStaticPage(slug);
  if (!page) notFound();
  return (
    <Container>
      <article className="mx-auto max-w-3xl">
        <PageHeading title={page.title} description={<span className="text-sm">Last updated {formatDate(page.updatedAt)}</span>}>
          <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: page.title }]} />
        </PageHeading>
        <MarkdownContent className="text-[1.0625rem]">{page.body}</MarkdownContent>
        {extra}
      </article>
    </Container>
  );
}
