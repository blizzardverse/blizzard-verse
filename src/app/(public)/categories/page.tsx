import type { Metadata } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import { Globe } from "@/components/site/globe";
import { PageHead } from "@/components/site/page-head";
import { pageMetadata } from "@/components/site/seo";
import { getCategories, getCollections } from "@/server/content";

export const metadata: Metadata = pageMetadata({ title: "Categories", description: "Browse free browser games by mood: runners, puzzles, arcade, racing, sports and action, plus hand-picked shelves for short breaks and dark evenings.", path: "/categories" });

export default async function CategoriesPage() {
  const [categories, collections] = await Promise.all([getCategories(), getCollections()]);
  return (
    <ViewTransition default="page">
      <div className="wrap page">
        <PageHead title="Categories" intro="Six kinds of worlds, and a few shelves we put together ourselves." />
        {[...categories.map((c) => ({ href: `/categories/${c.slug}`, name: c.name, intro: c.intro, games: c.games })), ...collections.map((c) => ({ href: `/collections/${c.slug}`, name: c.name, intro: c.intro, games: c.games }))].map((c) => (
          <section key={c.href} className="row-shelf">
            <div><h2><Link href={c.href}>{c.name}</Link></h2><p>{c.intro}</p><Link className="link" href={c.href}>{c.games.length === 1 ? "See the game" : `See all ${c.games.length}`}<span className="vh"> in {c.name}</span></Link></div>
            <ul className="hive">{c.games.slice(0, 8).map((g) => <li key={g.slug}><Globe game={g} /></li>)}</ul>
          </section>
        ))}
      </div>
    </ViewTransition>
  );
}
