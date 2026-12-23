import type { Metadata } from "next";
import { Suspense, ViewTransition } from "react";
import { AdBand } from "@/components/site/ad-band";
import { Finder, FinderFromUrl } from "@/components/site/finder";
import { JsonLd } from "@/components/site/json-ld";
import { PageHead } from "@/components/site/page-head";
import { pageMetadata } from "@/components/site/seo";
import { buildTime, absoluteUrl, getCategories, getGames, getSearchItems, isNew } from "@/server/content";

export async function generateMetadata(): Promise<Metadata> {
  const n = (await getGames()).length;
  return pageMetadata({ title: "All games", description: `All ${n} free browser games on one page: runners, puzzles, racing, sports and action. Search, filter and play on your phone or computer.`, path: "/games" });
}

export default async function GamesPage() {
  const [games, categories, items] = await Promise.all([getGames(), getCategories(), getSearchItems()]);
  const now = await buildTime();
  const props = {
    moods: categories.map(({ slug, name }) => ({ slug, name })),
    index: items.map(({ slug, title, words }) => ({ slug, title, words })),
    games: games.map((g) => ({ slug: g.slug, title: g.title, line: g.line, theme: g.theme, art: g.art, cover: g.cover, category: g.category, fresh: isNew(g, now), released: g.released })),
    ad: <AdBand place="catalog" />,
  };
  return (
    <ViewTransition default="page">
      <div className="wrap page">
        <JsonLd data={{ "@type": "ItemList", itemListElement: games.map((g, i) => ({ "@type": "ListItem", position: i + 1, url: absoluteUrl(`/games/${g.slug}`), name: g.title })) }} />
        <PageHead title="All games" intro={`${games.length} worlds, one shelf. Everything here is free and runs in your browser.`} />
        <Suspense fallback={<Finder {...props} />}><FinderFromUrl {...props} /></Suspense>
      </div>
    </ViewTransition>
  );
}
