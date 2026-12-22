import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ViewTransition } from "react";
import { COLLECTIONS } from "@/content/catalog";
import { Globe } from "@/components/site/globe";
import { PageHead } from "@/components/site/page-head";
import { pageMetadata } from "@/components/site/seo";
import { getCollections } from "@/server/content";

type Params = Promise<{ slug: string }>;
export function generateStaticParams() {
  return COLLECTIONS.map((c) => ({ slug: c.slug }));
}
const find = async (slug: string) => (await getCollections()).find((c) => c.slug === slug) ?? null;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const c = await find((await params).slug);
  return c ? pageMetadata({ title: c.name, description: `${c.intro} ${c.games.map((g) => g.title).join(", ")}.`, path: `/collections/${c.slug}` }) : { title: "Not found", robots: { index: false } };
}

export default async function CollectionPage({ params }: { params: Params }) {
  const c = await find((await params).slug);
  if (!c) notFound();
  return (
    <ViewTransition default="page">
      <div className="wrap page">
        <PageHead title={c.name} intro={c.intro} trail={[{ label: "Categories", href: "/categories" }]} />
        <ul className="picks">
          {c.games.map((g, i) => <li key={g.slug}><Globe game={g} eager={i < 4} /><p>{g.line}</p></li>)}
        </ul>
      </div>
    </ViewTransition>
  );
}
