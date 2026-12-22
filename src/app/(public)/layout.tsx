import type { Metadata } from "next";
import { headers } from "next/headers";
import { getPublicSite } from "@/server/services/settings";
import { env } from "@/config/env";
import { SiteConfigProvider } from "@/components/public/site-config";
import { SiteHeader } from "@/components/public/site-header";
import { SiteFooter } from "@/components/public/site-footer";
import { AnnouncementBanner } from "@/components/public/announcement-banner";
import { ConsentBanner } from "@/components/public/consent-banner";
import { siteUrl } from "@/components/public/seo";
import { MonetizationProvider } from "@/components/monetization/monetization-provider";
import { monetizationConfig } from "@/config/monetization";
import { SpotlightField } from "@/components/motion/spotlight-field";

// Public pages read live catalog data from the database on every request.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const site = await getPublicSite();
  const template = site.defaultSeo.titleTemplate.includes("%s") ? site.defaultSeo.titleTemplate : `%s | ${site.brandName}`;
  const verification = site.googleSiteVerification || env().GOOGLE_SITE_VERIFICATION || null;
  return {
    metadataBase: new URL(siteUrl()),
    title: { template, default: site.tagline ? `${site.brandName}: ${site.tagline}` : site.brandName },
    description: site.defaultSeo.description,
    applicationName: site.brandName,
    openGraph: {
      siteName: site.brandName,
      type: "website",
      locale: "en_US",
      ...(site.defaultSeo.ogImage ? { images: [{ url: site.defaultSeo.ogImage }] } : {}),
    },
    twitter: { card: "summary_large_image" },
    ...(verification ? { verification: { google: verification } } : {}),
    // AdSense site verification (meta tag method) once a publisher id is configured.
    ...(adsenseAccountMeta() ? { other: { "google-adsense-account": adsenseAccountMeta() ?? "" } } : {}),
  };
}

function adsenseAccountMeta(): string | null {
  const c = monetizationConfig();
  return c.publisherId && (c.adsMode !== "disabled" || c.h5Mode !== "disabled") ? c.publisherId : null;
}

const MOTION_CSS =
  "html[data-motion=reduce] *,html[data-motion=reduce] *::before,html[data-motion=reduce] *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const [site, h] = await Promise.all([getPublicSite(), headers()]);
  const nonce = h.get("x-nonce") ?? undefined;
  return (
    <SiteConfigProvider
      config={{
        brandName: site.brandName,
        consentMode: site.analyticsConsentMode,
        historyRetentionDays: site.historyRetentionDays,
        adsEnabled: site.adsEnabled,
        leaderboardsEnabled: site.leaderboardsEnabled,
        nonce,
      }}
    >
      <MonetizationProvider nonce={nonce} consentMode={site.analyticsConsentMode} siteAdsEnabled={site.adsEnabled}>
      <style nonce={nonce}>{MOTION_CSS}</style>
      <a
        href="#main"
        className="fixed left-3 top-3 z-[100] -translate-y-24 rounded-sm bg-frost px-4 py-2 text-sm font-semibold text-frost-ink transition-transform focus-visible:translate-y-0"
      >
        Skip to content
      </a>
      {site.announcement ? <AnnouncementBanner banner={site.announcement} /> : null}
      <SiteHeader site={site} />
      <main id="main" tabIndex={-1} className="min-h-[60vh] outline-none">
        {children}
      </main>
      <SiteFooter site={site} />
      <ConsentBanner mode={site.analyticsConsentMode} />
      {/* One delegated pointer listener for card spotlights (mouse only; off with reduced motion). */}
      <SpotlightField />
      </MonetizationProvider>
    </SiteConfigProvider>
  );
}
