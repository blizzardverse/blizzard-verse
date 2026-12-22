import type { Metadata } from "next";
import { listCategories } from "@/server/services/taxonomy/public";
import { getPublicSite } from "@/server/services/settings";
import { Container, PageHeading } from "@/components/public/container";
import { CategoryTiles } from "@/components/public/category-tiles";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { EmptyState } from "@/components/ui/empty-state";
import { pageMetadata } from "@/components/public/seo";

export async function generateMetadata(): Promise<Metadata> {
  const site = await getPublicSite();
  return pageMetadata({ title: "Game categories", description: `Find free browser games on ${site.brandName} by category: puzzle, action, racing, strategy and more.`, path: "/categories" });
}

export default async function CategoriesPage() {
  const categories = await listCategories({ withCounts: true });
  return (
    <Container>
      <PageHeading title="Categories" description="Pick a genre and start playing.">
        <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Categories" }]} />
      </PageHeading>
      {categories.length ? (
        <CategoryTiles categories={categories} headingLevel={2} />
      ) : (
        <EmptyState title="No categories yet" description="Categories appear here once games are published." />
      )}
    </Container>
  );
}
