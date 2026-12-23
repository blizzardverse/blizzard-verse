import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ViewTransition } from "react";
import { CATEGORIES } from "@/content/catalog";
import { AdBand } from "@/components/site/ad-band";
import { Globe } from "@/components/site/globe";
import { PageHead } from "@/components/site/page-head";
import { pageMetadata } from "@/components/site/seo";
import { buildTime, getCategories, isNew } from "@/server/content";

type Params = Promise<{ slug: string }>;
export function generateStaticParams() {
  return CATEGORIES.map((c) => ({ slug: c.slug }));
}
const find = async (slug: string) => (await getCategories()).find((c) => c.slug === slug) ?? null;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const c = await find((await params).slug);
  return c ? pageMetadata({ title: `Free ${c.title.toLowerCase()} online`, description: `${c.intro} ${c.more}`, path: `/categories/${c.slug}` }) : { title: "Not found", robots: { index: false } };
}

export default async function CategoryPage({ params }: { params: Params }) {
  const c = await find((await params).slug);
  if (!c) notFound();
  const now = await buildTime();
  return (
    <ViewTransition default="page">
      <div className="wrap page">
        <PageHead title={c.title} intro={c.intro} trail={[{ label: "Categories", href: "/categories" }]} />
        <ul className="shelf shelf-big">{c.games.map((g, i) => <li key={g.slug}><Globe game={g} eager={i < 6} tag={isNew(g, now) ? "New" : undefined} /></li>)}</ul>
        <p className="page-note">{c.more}</p>
        {c.games.length >= 6 ? <AdBand place="catalog" /> : null}
      </div>
    </ViewTransition>
  );
}
