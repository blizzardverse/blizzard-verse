import type { Metadata } from "next";
import { AdsManager } from "@/components/admin/content/ads-manager";
import { MonetizationPanel } from "@/components/monetization/admin/monetization-panel";
import { safeLoad } from "@/components/admin/load";
import { Forbidden, LoadError, PageHeader } from "@/components/admin/ui";
import { requireAdminPage } from "@/server/security/admin-page";
import { adsMasterEnabled, listAdPlacements } from "@/server/services/admin/ads";
import { getMonetizationAdmin } from "@/server/services/admin/ads-monetization";

export const metadata: Metadata = { title: "Advertisements" };

export default async function AdsPage() {
  const ctx = await requireAdminPage("ads.write");
  if (!ctx.allowed) return <Forbidden need="ads.write" />;
  const data = await safeLoad("ads", async () => ({ items: await listAdPlacements(ctx), enabled: await adsMasterEnabled(ctx), monetization: await getMonetizationAdmin(ctx) }));
  return (
    <>
      <PageHeader
        crumbs={[{ label: "Content" }, { label: "Advertisements" }]}
        title="Advertisements"
        description="Configure each ad placement. Placements stay hidden unless the placement, the site-wide ads switch and the environment (publisher id + ads mode) all allow it."
      />
      {data ? (
        <div className="flex flex-col gap-6">
          <MonetizationPanel initial={data.monetization} />
          <AdsManager items={data.items} adsEnabled={data.enabled} canEditSettings={ctx.permissions.has("settings.write")} publisherId={data.monetization.env.publisherId} />
        </div>
      ) : (
        <LoadError what="ad placements" />
      )}
    </>
  );
}
