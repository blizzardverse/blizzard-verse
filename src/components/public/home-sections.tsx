import Image from "next/image";
import type { HomeSectionDTO } from "@/types/dto";
import { buttonClasses } from "@/components/ui/button";
import { Hero } from "./hero";
import { SectionHeader } from "./section-header";
import { GameCard, GameGrid } from "./game-card";
import { ScrollRow } from "./scroll-row";
import { CategoryTiles } from "./category-tiles";
import { AdSlot } from "./ad-slot";
import { ImpressionTracker } from "./impressions";
import { Container } from "./container";
import { SafeLink } from "@/components/ui/safe-link";

function PromoBanner({ section }: { section: Extract<HomeSectionDTO, { type: "banner" }> }) {
  const b = section.banner;
  const href = b.linkHref;
  return (
    <section aria-label={section.title || "Promotion"} className="relative isolate overflow-hidden rounded-lg border border-line bg-surface">
      {b.image ? (
        <div className="absolute inset-y-0 right-0 -z-10 w-full md:w-1/2">
          <Image src={b.image} alt="" fill sizes="(min-width:768px) 45vw, 100vw" className="object-cover" />
          <div aria-hidden className="absolute inset-0 bg-[linear-gradient(to_right,var(--color-surface)_0%,rgb(18_21_25/0.6)_50%,rgb(18_21_25/0)_100%)] max-md:bg-surface/80" />
        </div>
      ) : null}
      <div className="flex max-w-xl flex-col items-start gap-4 p-6 sm:p-10">
        {section.title ? <h2 className="text-2xl font-semibold tracking-[-0.03em] text-fg sm:text-3xl">{section.title}</h2> : null}
        <p className="text-base leading-relaxed text-fg/80">{b.message}</p>
        {href && b.linkLabel ? (
          <SafeLink href={href} className={buttonClasses("secondary", "md")} invalid={null}>
            {b.linkLabel}
          </SafeLink>
        ) : null}
      </div>
    </section>
  );
}

/** Renders one resolved homepage section. Sections arrive pre-resolved and non-empty. */
export function HomeSection({ section, index }: { section: HomeSectionDTO; index: number }) {
  switch (section.type) {
    case "hero":
      return <Hero title={section.title} subtitle={section.subtitle} games={section.games} ctaLabel={section.ctaLabel} ctaHref={section.ctaHref} isPageHeading={index === 0} />;
    case "popular_categories":
      return (
        <Container>
          <section aria-labelledby={`s-${section.id}`} className="flex flex-col gap-4">
            <SectionHeader id={`s-${section.id}`} title={section.title} subtitle={section.subtitle} ctaHref="/categories" ctaLabel="All categories" />
            <CategoryTiles categories={section.categories} />
          </section>
        </Container>
      );
    case "banner":
      return (
        <Container>
          <PromoBanner section={section} />
        </Container>
      );
    case "ad":
      return (
        <Container>
          <AdSlot ad={section.ad} />
        </Container>
      );
    default: {
      const headingId = `s-${section.id}`;
      const header = <SectionHeader id={headingId} title={section.title} subtitle={section.subtitle} ctaLabel={section.ctaLabel} ctaHref={section.ctaHref} />;
      return (
        <Container>
          <section aria-labelledby={headingId}>
            <ImpressionTracker list={`home:${section.type}:${section.id}`}>
              {section.display === "row" ? (
                <ScrollRow label={section.title} header={header}>
                  {section.games.map((g) => (
                    <li key={g.id}>
                      <GameCard game={g} layout="row" priority={index === 0} />
                    </li>
                  ))}
                </ScrollRow>
              ) : (
                <div className="flex flex-col gap-4">
                  {header}
                  <GameGrid games={section.games} layout={section.display === "large" ? "large" : "grid"} />
                </div>
              )}
            </ImpressionTracker>
          </section>
        </Container>
      );
    }
  }
}
