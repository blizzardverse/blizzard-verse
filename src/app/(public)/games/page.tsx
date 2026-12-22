import type { Metadata } from "next";
import { listGames } from "@/server/services/games/public";
import { getAdSlots } from "@/server/services/ads/public";
import { getPublicSite } from "@/server/services/settings";
import { getTagBySlug, getCategoryBySlug } from "@/server/services/taxonomy/public";
import { Container, PageHeading } from "@/components/public/container";
import { GameFilters, listHref, parseListParams } from "@/components/public/game-filters";
import { GameList, NoGames } from "@/components/public/game-list";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { pageMetadata } from "@/components/public/seo";

type SP = Promise<Record<string, string | string[] | undefined>>;
const PAGE_SIZE = 24;

export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const [sp, site] = await Promise.all([searchParams, getPublicSite()]);
  const p = parseListParams(sp, { sort: "popular" });
  const tag = p.tag ? await getTagBySlug(p.tag) : null;
  const title = tag ? `${tag.name} games` : "All games";
  const varied = !!(p.filter || p.device || p.tag || p.category || p.sort !== "popular");
  const canonicalParams = { sort: p.sort, page: p.page };
  const meta = pageMetadata({
    title: p.page > 1 ? `${title}, page ${p.page}` : title,
    description: tag ? `Play free ${tag.name} browser games on ${site.brandName}.` : `Browse every free browser game on ${site.brandName}. Sort by most played, newest or top rated.`,
    // Filtered variants canonicalize to the unfiltered list; paging keeps its own canonical.
    path: varied ? "/games" : listHref("/games", canonicalParams, "popular"),
    noindex: varied || p.page > 1,
  });
  return meta;
}

export default async function GamesPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const p = parseListParams(sp, { sort: "popular" });
  const [result, ads, tag, category] = await Promise.all([
    listGames({ sort: p.sort, filter: p.filter, device: p.device, category: p.category, tag: p.tag, page: p.page, pageSize: PAGE_SIZE }),
    getAdSlots(),
    p.tag ? getTagBySlug(p.tag) : Promise.resolve(null),
    p.category ? getCategoryBySlug(p.category) : Promise.resolve(null),
  ]);
  const scope = tag ?? category;
  const title = scope ? `${scope.name} games` : "All games";

  return (
    <Container>
      <PageHeading title={title} description={tag ? `Games tagged ${tag.name}.` : "Every game in the catalog. Free to play in your browser, no downloads."}>
        <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Games", href: scope ? "/games" : undefined }, ...(scope ? [{ label: scope.name }] : [])]} />
      </PageHeading>
      <div className="mb-10 border-y border-line py-4">
        <GameFilters base="/games" params={p} defaultSort="popular" />
      </div>
      <GameList
        result={result}
        list="games"
        ad={ads.games_list ?? null}
        hrefFor={(page) => listHref("/games", { ...p, page }, "popular")}
        empty={<NoGames resetHref="/games" />}
      />
    </Container>
  );
}
