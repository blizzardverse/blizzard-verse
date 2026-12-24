import type { Metadata } from "next";
import { ViewTransition } from "react";
import { MyShelf } from "@/components/site/my-shelf";
import { PageHead } from "@/components/site/page-head";
import { pageMetadata } from "@/components/site/seo";
import { getGames, getSite } from "@/server/content";

export const metadata: Metadata = pageMetadata({ title: "My shelf", description: "Your saved games, best scores and settings, kept in this browser.", path: "/my", noindex: true });

export default async function MyPage() {
  const [games, site] = await Promise.all([getGames(), getSite()]);
  return (
    <ViewTransition default="page">
      <div className="wrap page">
        <PageHead title="My shelf" intro={site.services ? "Saved games, best scores and your settings, kept in this browser." : "Saved games, best scores and your settings. All of it lives in this browser and nowhere else."} />
        <MyShelf services={site.services} games={games.map((g) => ({ slug: g.slug, title: g.title, line: g.line, theme: g.theme, art: g.art, cover: g.cover, achievements: g.achievements.length }))} />
      </div>
    </ViewTransition>
  );
}
