import type { Metadata } from "next";
import { getPublicSite } from "@/server/services/settings";
import { getResolvedHomepage } from "@/server/services/homepage/public";
import { HomeSection } from "@/components/public/home-sections";
import { MyGamesShelves } from "@/components/public/my-games";
import { DailyChallengeCard } from "@/components/public/daily-challenge";
import { Container } from "@/components/public/container";
import { JsonLd } from "@/components/public/json-ld";
import { pageMetadata, absoluteUrl, siteUrl } from "@/components/public/seo";
import { EmptyState } from "@/components/ui/empty-state";
import { readSession } from "@/server/security/session";
import { objectIdSchema } from "@/server/services/shared/ids";
import { getAdSlots } from "@/server/services/ads/public";
import { placeHomeAds } from "@/lib/monetization/placement";

type HomeProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * `?preview=<configId>` renders a draft homepage, but only for a signed-in
 * admin with content.write. Everyone else gets the published homepage.
 */
async function previewConfigId(searchParams: HomeProps["searchParams"]): Promise<string | undefined> {
  const raw = (await searchParams).preview;
  if (typeof raw !== "string") return undefined;
  const id = objectIdSchema.safeParse(raw);
  if (!id.success) return undefined;
  const admin = await readSession();
  return admin?.permissions.has("content.write") ? String(id.data) : undefined;
}

export async function generateMetadata({ searchParams }: HomeProps): Promise<Metadata> {
  const site = await getPublicSite();
  if ((await searchParams).preview !== undefined) return { title: "Homepage preview", robots: { index: false, follow: false } };
  return pageMetadata({
    title: site.tagline ? `${site.brandName}: ${site.tagline}` : site.brandName,
    absoluteTitle: true,
    description: site.defaultSeo.description,
    path: "/",
    image: site.defaultSeo.ogImage,
  });
}

export default async function HomePage({ searchParams }: HomeProps) {
  const previewId = await previewConfigId(searchParams);
  const [site, resolved, adSlots] = await Promise.all([
    getPublicSite(),
    getResolvedHomepage(previewId ? { previewConfigId: previewId } : undefined),
    getAdSlots(),
  ]);
  // Ads between sections: builder "Ad" sections, density-limited; Home — middle as a fallback.
  const sections = placeHomeAds(resolved, adSlots.home_mid ?? null);
  const heroIndex = sections.findIndex((s) => s.type === "hero");
  const hero = heroIndex === 0 ? sections[0] : undefined;
  const rest = hero ? sections.slice(1) : sections;

  return (
    <>
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "Organization",
            name: site.brandName,
            url: siteUrl(),
            logo: absoluteUrl("/icon.svg"),
            ...(site.contactEmail ? { email: site.contactEmail } : {}),
            ...(site.social.length ? { sameAs: site.social.map((s) => s.href).filter((h) => /^https:\/\//.test(h)) } : {}),
          },
          {
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: site.brandName,
            url: siteUrl(),
            potentialAction: {
              "@type": "SearchAction",
              target: { "@type": "EntryPoint", urlTemplate: `${siteUrl()}/search?q={search_term_string}` },
              "query-input": "required name=search_term_string",
            },
          },
        ]}
      />
      {hero ? <HomeSection section={hero} index={0} /> : <h1 className="sr-only">{site.brandName}</h1>}
      <div className="flex flex-col gap-14 pt-10 sm:gap-16 sm:pt-12">
        <MyGamesShelves />
        <Container>
          <DailyChallengeCard />
        </Container>
        {rest.map((s, i) => (
          <HomeSection key={s.id} section={s} index={i + 1} />
        ))}
        {sections.length === 0 ? (
          <Container>
            <EmptyState title="The arcade is being set up" description="Games will appear here as soon as they're published. Check back shortly." icon="sparkle" />
          </Container>
        ) : null}
      </div>
    </>
  );
}
