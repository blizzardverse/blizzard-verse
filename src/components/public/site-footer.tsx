import Link from "next/link";
import type { NavItemDTO, PublicSiteDTO } from "@/types/dto";
import { Wordmark } from "./brand";
import { SafeLink } from "@/components/ui/safe-link";

function FooterLink({ item }: { item: NavItemDTO }) {
  const cls = "text-sm text-muted transition-colors hover:text-fg";
  return (
    <SafeLink href={item.href} className={cls}>
      {item.label}
    </SafeLink>
  );
}

function Column({ title, items }: { title: string; items: NavItemDTO[] }) {
  if (!items.length) return null;
  return (
    <nav aria-label={title}>
      <h2 className="font-sans text-sm font-semibold tracking-normal text-fg">{title}</h2>
      <ul className="mt-3 flex flex-col gap-2.5">
        {items.map((i) => (
          <li key={`${i.href}-${i.label}`}>
            <FooterLink item={i} />
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function SiteFooter({ site }: { site: PublicSiteDTO }) {
  const year = new Date().getUTCFullYear();
  return (
    <footer className="mt-24 border-t border-line bg-surface">
      <div className="mx-auto grid max-w-[90rem] gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr] lg:px-10">
        <div className="max-w-xs">
          <Link href="/" className="inline-block rounded-sm" aria-label={`${site.brandName} home`}>
            <Wordmark text={site.logoText || site.brandName} />
          </Link>
          {site.tagline ? <p className="mt-4 text-sm leading-relaxed text-muted">{site.tagline}</p> : null}
          {site.contactEmail ? (
            <p className="mt-4 text-sm">
              <a href={`mailto:${site.contactEmail}`} className="text-fg/85 hover:text-fg">
                {site.contactEmail}
              </a>
            </p>
          ) : null}
        </div>
        <Column title="Explore" items={site.menus.footerPrimary} />
        <Column title="Company" items={site.menus.footerSecondary} />
        <Column title="Follow" items={site.social} />
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-[90rem] flex-col gap-4 px-4 py-6 text-sm text-muted sm:px-6 md:flex-row md:items-center md:justify-between lg:px-10">
          <p>
            © {year} {site.brandName}
            {site.businessAddress ? <span className="block text-xs md:ml-3 md:inline">{site.businessAddress}</span> : null}
          </p>
          {site.menus.footerLegal.length ? (
            <nav aria-label="Legal">
              <ul className="flex flex-wrap gap-x-5 gap-y-2">
                {site.menus.footerLegal.map((i) => (
                  <li key={`${i.href}-${i.label}`}>
                    <FooterLink item={i} />
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
        </div>
      </div>
    </footer>
  );
}
