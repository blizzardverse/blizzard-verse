import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCollectionBySlug } from "@/server/services/taxonomy/public";
import { Container, PageHeading } from "@/components/public/container";
import { GameGrid } from "@/components/public/game-card";
import { ImpressionTracker } from "@/components/public/impressions";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { EmptyState } from "@/components/ui/empty-state";
import { MarkdownContent } from "@/components/ui/markdown";
import { pageMetadata, absoluteUrl } from "@/components/public/seo";
import { JsonLd } from "@/components/public/json-ld";
import { pluralize } from "@/lib/format";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const c = await getCollectionBySlug(slug);
  if (!c) return { title: "Collection not found", robots: { index: false } };
  return pageMetadata({
    title: c.name,
    description: c.description || `${c.name}: a hand-picked collection of ${pluralize(c.games.length, "free browser game")}.`,
    path: `/collections/${c.slug}`,
    image: c.artwork,
    seo: c.seo,
  });
}

export default async function CollectionPage({ params }: Props) {
  const { slug } = await params;
  const c = await getCollectionBySlug(slug);
  if (!c) notFound();
  const url = absoluteUrl(`/collections/${c.slug}`);
  return (
    <Container>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: c.name,
          url,
          numberOfItems: c.games.length,
          itemListElement: c.games.map((g, i) => ({ "@type": "ListItem", position: i + 1, url: absoluteUrl(`/games/${g.slug}`), name: g.title })),
        }}
      />
      <PageHeading title={c.name} description={c.description ? <MarkdownContent>{c.description}</MarkdownContent> : undefined}>
        <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Games", href: "/games" }, { label: c.name }]} />
      </PageHeading>
      {c.games.length ? (
        <ImpressionTracker list={`collection:${c.slug}`}>
          <GameGrid games={c.games} headingLevel={2} />
        </ImpressionTracker>
      ) : (
        <EmptyState title="This collection is empty right now" description="Its games may have been unpublished. Browse the full catalog instead." action={<Link className="text-sm font-medium text-frost underline underline-offset-4" href="/games">Browse all games</Link>} />
      )}
    </Container>
  );
}
