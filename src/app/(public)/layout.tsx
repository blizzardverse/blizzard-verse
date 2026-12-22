import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import Link from "next/link";
import { MonetizationProvider } from "@/components/monetization/monetization-provider";
import { Consent } from "@/components/site/consent";
import { Footer } from "@/components/site/footer";
import { GlobeLife } from "@/components/site/globe-life";
import { Header } from "@/components/site/header";
import { POWER_SCRIPT } from "@/components/site/power";
import { SiteProvider } from "@/components/site/provider";
import { monetizationConfig } from "@/config/monetization";
import { getCategories, getCollections, getSearchItems, getSite, siteUrl } from "@/server/content";
import "./site.css";

const display = localFont({ src: "../../fonts/anybody.woff2", variable: "--f-display", weight: "820", display: "swap", declarations: [{ prop: "font-stretch", value: "50% 150%" }], adjustFontFallback: false });
const text = localFont({ src: "../../fonts/mona-sans.woff2", variable: "--f-text", weight: "400 800", display: "swap" });

/** Pages are prerendered. Content from the admin is picked up at once (on publish) or within the hour. */
export const revalidate = 3600;

export const viewport: Viewport = { themeColor: "#f4f8ff", colorScheme: "light", width: "device-width", initialScale: 1, viewportFit: "cover" };

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite(), ads = monetizationConfig();
  return {
    metadataBase: new URL(siteUrl()),
    title: { template: site.defaultSeo.titleTemplate.includes("%s") ? site.defaultSeo.titleTemplate : `%s | ${site.brandName}`, default: `${site.brandName}: free browser games` },
    description: site.defaultSeo.description,
    applicationName: site.brandName,
    openGraph: { siteName: site.brandName, type: "website", locale: "en_US" },
    twitter: { card: "summary_large_image" },
    ...(site.googleSiteVerification ? { verification: { google: site.googleSiteVerification } } : {}),
    // Proves ownership to AdSense as soon as a publisher id is set, before any ad runs.
    ...(ads.publisherId ? { other: { "google-adsense-account": ads.publisherId } } : {}),
  };
}

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const [site, items, categories, collections] = await Promise.all([getSite(), getSearchItems(), getCategories(), getCollections()]);
  const note = site.announcement;
  return (
    <div className={`site ${display.variable} ${text.variable}`}>
      <script dangerouslySetInnerHTML={{ __html: POWER_SCRIPT }} />
      <SiteProvider consentMode={site.analyticsConsentMode} services={site.services}>
        <MonetizationProvider nonce={undefined} consentMode={site.analyticsConsentMode} siteAdsEnabled={site.adsEnabled}>
          <a href="#main" className="skip">Skip to content</a>
          <div id="top" aria-hidden="true" />
          <Header games={items} brand={site.brandName} />
          {note ? <p className="ribbon">{note.message}{note.linkHref ? <> <Link href={note.linkHref} className="link">{note.linkLabel ?? "Read more"}</Link></> : null}</p> : null}
          <main id="main" tabIndex={-1}>{children}</main>
          <Footer brand={site.brandName} games={items.map(({ slug, title }) => ({ slug, title }))} categories={categories.map(({ slug, name }) => ({ slug, name }))} collections={collections.map(({ slug, name }) => ({ slug, name }))} social={site.social} />
          <Consent stats={site.services} />
          <GlobeLife />
        </MonetizationProvider>
      </SiteProvider>
    </div>
  );
}
