import Link from "next/link";
import Image from "next/image";
import type { GameDetailDTO } from "@/types/dto";
import { buttonClasses } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { DeviceIcons, RatingInline } from "./game-card";
import { formatCount } from "@/lib/format";
import { SafeLink } from "@/components/ui/safe-link";
import { RevealText } from "@/components/motion/reveal-text";
import { PixelSnow } from "@/components/motion/pixel-snow";
import { Magnetic } from "@/components/motion/magnetic";

/**
 * Homepage stage: the lead game's artwork fills the right of the frame and
 * fades into the page; the title is set large in the display face. Other hero
 * picks sit beneath as a small, plain list.
 *
 * Motion (docs/UI-MOTION.md): when the hero opens the page, the title settles
 * out of a frost blur and sparse pixel snow drifts behind it (desktop/tablet
 * only); "Play now" leans toward a nearby mouse. All of it is off with
 * reduced motion (OS or site preference).
 */
export function Hero({ title, subtitle, games, ctaLabel, ctaHref, isPageHeading = true }: { title: string; subtitle: string | null; games: GameDetailDTO[]; ctaLabel: string | null; ctaHref: string | null; isPageHeading?: boolean }) {
  const Heading = isPageHeading ? "h1" : "h2";
  const [lead, ...rest] = games;
  if (!lead) return null;
  const art = lead.banner ?? lead.thumbnail;
  return (
    <section aria-labelledby="hero-title" className="relative isolate overflow-hidden border-b border-line">
      {art ? (
        <div className="absolute inset-0 -z-10 lg:left-[30%]">
          <Image src={art} alt="" fill priority sizes="(min-width:1024px) 70vw, 100vw" className="object-cover" />
          <div aria-hidden className="absolute inset-0 bg-[linear-gradient(to_right,var(--color-ink)_0%,rgb(11_13_16/0.55)_45%,rgb(11_13_16/0)_75%),linear-gradient(to_top,var(--color-ink)_0%,rgb(11_13_16/0)_45%)] max-lg:bg-[linear-gradient(to_top,var(--color-ink)_12%,rgb(11_13_16/0.7)_55%,rgb(11_13_16/0.2)_100%)]" />
        </div>
      ) : null}
      {isPageHeading ? (
        <div aria-hidden className="absolute inset-0 -z-10">
          <PixelSnow />
        </div>
      ) : null}
      <div className="mx-auto flex min-h-[30rem] max-w-[90rem] flex-col justify-end px-4 pb-10 pt-40 sm:px-6 md:min-h-[34rem] lg:min-h-[38rem] lg:px-10 lg:pb-14">
        <p className="flex items-center gap-2 text-sm font-medium text-frost">
          <Icon name="sparkle" size={16} />
          {title}
        </p>
        {isPageHeading ? (
          <RevealText as="h1" id="hero-title" text={lead.title} className="mt-4 max-w-[14ch] text-balance font-display text-[2.75rem] font-bold leading-[0.95] tracking-[-0.045em] text-fg sm:text-6xl lg:text-[5.25rem]" />
        ) : (
          <Heading className="mt-4 max-w-[14ch] text-balance font-display text-[2.75rem] font-bold leading-[0.95] tracking-[-0.045em] text-fg sm:text-6xl lg:text-[5.25rem]">{lead.title}</Heading>
        )}
        <p className="mt-5 max-w-[46ch] text-base leading-relaxed text-fg/80 sm:text-lg">{subtitle || lead.shortDescription}</p>
        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-muted">
          {lead.category ? (
            <Link href={`/categories/${lead.category.slug}`} className="hover:text-fg">
              {lead.category.name}
            </Link>
          ) : null}
          <RatingInline rating={lead.rating} />
          {lead.plays > 0 ? <span>{formatCount(lead.plays)} plays</span> : null}
          <DeviceIcons devices={lead.devices} />
        </div>
        <div className="mt-8 flex flex-wrap gap-3">
          <Magnetic>
            <Link href={`/games/${lead.slug}#play`} className={buttonClasses("primary", "lg", "pl-5")}>
              <Icon name="play" size={18} />
              Play now
            </Link>
          </Magnetic>
          {ctaHref ? (
            <SafeLink href={ctaHref} invalid={null} className={buttonClasses("quiet", "lg", "bg-ink/40")}>
              {ctaLabel || "Browse games"}
            </SafeLink>
          ) : null}
        </div>
        {rest.length ? (
          <ul aria-label="More featured games" className="mt-12 grid max-w-3xl grid-cols-2 gap-3 sm:grid-cols-3">
            {rest.slice(0, 3).map((g) => (
              <li key={g.id}>
                <Link href={`/games/${g.slug}`} className="group flex items-center gap-3 rounded-sm p-1 pr-2 hover:bg-raised/70">
                  <span className="relative aspect-video w-20 shrink-0 overflow-hidden rounded-[5px] bg-raised">
                    {g.thumbnail ? <Image src={g.thumbnail} alt="" fill sizes="80px" className="object-cover" /> : null}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-fg">{g.title}</span>
                    {g.category ? <span className="block truncate text-xs text-muted">{g.category.name}</span> : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
