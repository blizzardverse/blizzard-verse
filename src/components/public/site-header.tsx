import Link from "next/link";
import type { PublicSiteDTO } from "@/types/dto";
import { Icon } from "@/components/ui/icons";
import { Wordmark } from "./brand";
import { NavLinks } from "./nav-links";
import { SearchBox } from "./search-box";
import { MobileMenu } from "./mobile-menu";

export function SiteHeader({ site }: { site: PublicSiteDTO }) {
  const name = site.logoText || site.brandName;
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-ink/95 supports-[backdrop-filter]:bg-ink/85 supports-[backdrop-filter]:backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-[90rem] items-center gap-4 px-4 sm:px-6 lg:gap-8 lg:px-10">
        <Link href="/" className="rounded-sm" aria-label={`${site.brandName} home`}>
          <Wordmark text={name} />
        </Link>
        <nav aria-label="Main" className="hidden lg:block">
          <NavLinks items={site.menus.header} />
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <SearchBox className="hidden w-[min(26rem,34vw)] md:block" />
          <Link
            href="/my"
            className="hidden h-10 items-center gap-2 rounded-sm px-3 text-sm font-medium text-muted transition-colors hover:bg-raised hover:text-fg lg:inline-flex"
          >
            <Icon name="heart" size={18} />
            My games
          </Link>
          <Link href="/search" aria-label="Search" className="grid size-10 place-items-center rounded-sm text-muted hover:bg-raised hover:text-fg md:hidden">
            <Icon name="search" />
          </Link>
          <MobileMenu items={site.menus.header} brandName={site.brandName} />
        </div>
      </div>
    </header>
  );
}
