import { getPublicSite } from "@/server/services/settings";
import { StaticPage, staticPageMetadata } from "@/components/public/static-page";

export function generateMetadata() {
  return staticPageMetadata("contact");
}

export default async function ContactPage() {
  const site = await getPublicSite();
  const extra =
    site.contactEmail || site.businessAddress ? (
      <dl className="mt-10 grid gap-6 rounded-md border border-line bg-surface p-6 sm:grid-cols-2">
        {site.contactEmail ? (
          <div>
            <dt className="text-sm text-muted">Email</dt>
            <dd className="mt-1">
              <a href={`mailto:${site.contactEmail}`} className="text-frost underline underline-offset-4">
                {site.contactEmail}
              </a>
            </dd>
          </div>
        ) : null}
        {site.businessAddress ? (
          <div>
            <dt className="text-sm text-muted">Address</dt>
            <dd className="mt-1 whitespace-pre-line text-fg">{site.businessAddress}</dd>
          </div>
        ) : null}
      </dl>
    ) : null;
  return <StaticPage slug="contact" extra={extra} />;
}
