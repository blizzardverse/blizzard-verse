import type { Metadata } from "next";
import Link from "next/link";
import { listGames } from "@/server/services/games/public";
import { listCategories } from "@/server/services/taxonomy/public";
import { Container, PageHeading } from "@/components/public/container";
import { SearchBox } from "@/components/public/search-box";
import { GameList } from "@/components/public/game-list";
import { GameGrid } from "@/components/public/game-card";
import { CategoryTiles } from "@/components/public/category-tiles";
import { EmptyState } from "@/components/ui/empty-state";
import { pageMetadata } from "@/components/public/seo";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const PAGE_SIZE = 24;

function readQuery(v: string | string[] | undefined): string {
  const s = (Array.isArray(v) ? v[0] : v) ?? "";
  return s.trim().replace(/\s+/g, " ").slice(0, 60);
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const q = readQuery((await searchParams).q);
  return pageMetadata({ title: q ? `Search results for “${q}”` : "Search games", description: "Search the catalog of free browser games.", path: "/search", noindex: true });
}

export default async function SearchPage({ searchParams }: Props) {
  const sp = await searchParams;
  const q = readQuery(sp.q);
  const pageRaw = Number(Array.isArray(sp.page) ? sp.page[0] : sp.page);
  const page = Number.isInteger(pageRaw) && pageRaw > 1 && pageRaw <= 100 ? pageRaw : 1;

  if (!q) {
    const categories = await listCategories({ withCounts: true });
    return (
      <Container>
        <PageHeading title="Search games" />
        <SearchBox className="max-w-2xl" autoFocus />
        {categories.length ? (
          <section aria-labelledby="browse" className="mt-14">
            <h2 id="browse" className="mb-4 text-xl font-semibold text-fg">
              Or browse by category
            </h2>
            <CategoryTiles categories={categories} />
          </section>
        ) : null}
      </Container>
    );
  }

  const result = await listGames({ q, page, pageSize: PAGE_SIZE });
  const recovery =
    result.items.length === 0
      ? await Promise.all([listCategories({ withCounts: true }), listGames({ sort: "popular", pageSize: 8 })])
      : null;

  return (
    <Container>
      <PageHeading title={`Results for “${q}”`} />
      <SearchBox className="mb-10 max-w-2xl" defaultValue={q} key={q} />
      <GameList
        result={result}
        list="search"
        hrefFor={(p) => `/search?q=${encodeURIComponent(q)}${p > 1 ? `&page=${p}` : ""}`}
        empty={
          <div className="flex flex-col gap-14">
            <EmptyState
              as="h2"
              icon="search"
              title={`No games match “${q}”`}
              description="Check the spelling, try a shorter word, or search for a genre like puzzle or racing."
              action={
                <Link href="/games" className="text-sm font-medium text-frost underline underline-offset-4">
                  Browse all games
                </Link>
              }
            />
            {recovery && recovery[0].length ? (
              <section aria-labelledby="try-category">
                <h2 id="try-category" className="mb-4 text-xl font-semibold text-fg">
                  Try a category
                </h2>
                <CategoryTiles categories={recovery[0]} />
              </section>
            ) : null}
            {recovery && recovery[1].items.length ? (
              <section aria-labelledby="popular-now">
                <h2 id="popular-now" className="mb-4 text-xl font-semibold text-fg">
                  Popular right now
                </h2>
                <GameGrid games={recovery[1].items} />
              </section>
            ) : null}
          </div>
        }
      />
    </Container>
  );
}
