import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCategoryBySlug } from "@/server/services/taxonomy/public";
import { listGames } from "@/server/services/games/public";
import { getAdSlots } from "@/server/services/ads/public";
import { getPublicSite } from "@/server/services/settings";
import { Container, PageHeading } from "@/components/public/container";
import { GameFilters, listHref, parseListParams } from "@/components/public/game-filters";
import { GameList, NoGames } from "@/components/public/game-list";
import { TrackView } from "@/components/public/track-view";
import { JsonLd } from "@/components/public/json-ld";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { MarkdownContent } from "@/components/ui/markdown";
import { pageMetadata, absoluteUrl } from "@/components/public/seo";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const PAGE_SIZE = 24;

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ slug }, sp, site] = await Promise.all([params, searchParams, getPublicSite()]);
  const category = await getCategoryBySlug(slug);
  if (!category) return { title: "Category not found", robots: { index: false } };
  const p = parseListParams(sp, { sort: "popular" });
  const varied = !!(p.filter || p.device || p.sort !== "popular");
  const base = `/categories/${category.slug}`;
  return pageMetadata({
    title: p.page > 1 ? `${category.name} games, page ${p.page}` : `${category.name} games`,
    description: category.description || `Play free ${category.name.toLowerCase()} games in your browser on ${site.brandName}.`,
    path: varied ? base : listHref(base, { page: p.page }, "popular"),
    image: category.artwork,
    seo: category.seo,
    noindex: varied || p.page > 1,
  });
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const category = await getCategoryBySlug(slug);
  if (!category) notFound();
  const p = parseListParams(sp, { sort: "popular" });
  const base = `/categories/${category.slug}`;
  const [result, ads] = await Promise.all([
    listGames({ category: category.slug, sort: p.sort, filter: p.filter, device: p.device, page: p.page, pageSize: PAGE_SIZE }),
    getAdSlots(),
  ]);
  return (
    <Container>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: absoluteUrl("/") },
            { "@type": "ListItem", position: 2, name: "Categories", item: absoluteUrl("/categories") },
            { "@type": "ListItem", position: 3, name: category.name, item: absoluteUrl(base) },
          ],
        }}
      />
      <TrackView name="category_view" categorySlug={category.slug} />
      <PageHeading title={`${category.name} games`} description={category.description ? <MarkdownContent>{category.description}</MarkdownContent> : undefined}>
        <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Categories", href: "/categories" }, { label: category.name }]} />
      </PageHeading>
      <div className="mb-10 border-y border-line py-4">
        <GameFilters base={base} params={p} defaultSort="popular" />
      </div>
      <GameList
        result={result}
        list={`category:${category.slug}`}
        ad={ads.games_list ?? null}
        hrefFor={(page) => listHref(base, { ...p, page }, "popular")}
        empty={<NoGames resetHref={base} />}
      />
    </Container>
  );
}
