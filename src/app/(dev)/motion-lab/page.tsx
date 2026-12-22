import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonClasses } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { RevealText } from "@/components/motion/reveal-text";
import { PixelSnow } from "@/components/motion/pixel-snow";
import { Magnetic } from "@/components/motion/magnetic";
import { SpotlightField } from "@/components/motion/spotlight-field";
import { SpotlightLayer, spotlightAttrs, spotlightScopeAttrs } from "@/components/motion/spotlight-layer";
import { CountUp } from "@/components/motion/count-up";
import { RevealGroup } from "@/components/motion/reveal-group";
import { SiteMotionToggle, SparkFavoriteDemo } from "@/components/motion/lab-controls";
import frost2048 from "../../../../docs/screens/frost-2048.png";
import glacierDash from "../../../../docs/screens/glacier-dash.png";
import iceSerpent from "../../../../docs/screens/ice-serpent.png";
import crystalCascade from "../../../../docs/screens/crystal-cascade.png";

/**
 * /motion-lab: every component from src/components/motion on mock data, for
 * design review, screenshots and tests/ui-motion. Dev only (404 in production),
 * no database access.
 */
export const dynamic = "force-dynamic";

interface MockGame {
  slug: string;
  title: string;
  category: string;
  plays: number;
  art: StaticImageData;
}

const GAMES: MockGame[] = [
  { slug: "frost-2048", title: "Frost 2048", category: "Puzzle", plays: 128_400, art: frost2048 },
  { slug: "glacier-dash", title: "Glacier Dash", category: "Action", plays: 86_210, art: glacierDash },
  { slug: "ice-serpent", title: "Ice Serpent", category: "Arcade", plays: 54_090, art: iceSerpent },
  { slug: "crystal-cascade", title: "Crystal Cascade", category: "Puzzle", plays: 31_870, art: crystalCascade },
];

function LabCard({ game, testId }: { game: MockGame; testId?: string }) {
  return (
    <article {...spotlightScopeAttrs} className="group relative flex flex-col gap-2.5" data-testid={testId}>
      <div {...spotlightAttrs} className="relative aspect-video overflow-hidden rounded-md bg-raised">
        <Image src={game.art} alt={`${game.title} cover art`} fill sizes="(min-width:1280px) 22vw, 46vw" className="object-cover transition-transform duration-300 ease-[var(--ease-out-soft)] group-hover:scale-[1.035]" />
        <div aria-hidden className="absolute inset-0 rounded-md ring-1 ring-inset ring-fg/5" />
        <SpotlightLayer />
      </div>
      <h3 className="truncate font-display text-[0.9375rem] font-semibold tracking-[-0.015em] text-fg">
        <Link href="#" className="outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:outline-2 focus-visible:after:outline-offset-4 focus-visible:after:outline-frost">
          {game.title}
        </Link>
      </h3>
      <p className="flex items-center gap-3 text-xs text-muted">
        <span>{game.category}</span>
        <CountUp value={game.plays} suffix=" plays" />
      </p>
    </article>
  );
}

function LabSection({ title, note, children, id }: { title: string; note: string; children: React.ReactNode; id: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mx-auto max-w-[90rem] px-4 py-14 sm:px-6 lg:px-10">
      <h2 id={`${id}-title`} className="text-2xl font-semibold text-fg">
        {title}
      </h2>
      <p className="mt-1 max-w-[70ch] text-sm text-muted">{note}</p>
      <div className="mt-6">{children}</div>
    </section>
  );
}

export default function MotionLabPage() {
  if (process.env.NODE_ENV === "production") notFound();
  const lead = GAMES[0];
  if (!lead) notFound();
  return (
    <main id="main">
      <SpotlightField />
      <div className="mx-auto flex max-w-[90rem] flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-10">
        <p className="font-display text-lg font-semibold">Motion lab</p>
        <SiteMotionToggle />
      </div>

      {/* Hero: RevealText + PixelSnow + Magnetic, same structure as components/public/hero.tsx */}
      <section aria-labelledby="hero-title" data-testid="hero" className="relative isolate overflow-hidden border-y border-line">
        <div className="absolute inset-0 -z-10 lg:left-[30%]">
          <Image src={lead.art} alt="" fill priority sizes="(min-width:1024px) 70vw, 100vw" className="object-cover" />
          <div aria-hidden className="absolute inset-0 bg-[linear-gradient(to_right,var(--color-ink)_0%,rgb(11_13_16/0.55)_45%,rgb(11_13_16/0)_75%),linear-gradient(to_top,var(--color-ink)_0%,rgb(11_13_16/0)_45%)] max-lg:bg-[linear-gradient(to_top,var(--color-ink)_12%,rgb(11_13_16/0.7)_55%,rgb(11_13_16/0.2)_100%)]" />
        </div>
        <div aria-hidden className="absolute inset-0 -z-10">
          <PixelSnow />
        </div>
        <div className="mx-auto flex min-h-[30rem] max-w-[90rem] flex-col justify-end px-4 pb-10 pt-40 sm:px-6 md:min-h-[34rem] lg:min-h-[38rem] lg:px-10 lg:pb-14">
          <p className="flex items-center gap-2 text-sm font-medium text-frost">
            <Icon name="sparkle" size={16} />
            Featured this week
          </p>
          <RevealText
            as="h1"
            id="hero-title"
            text={lead.title}
            className="mt-4 max-w-[14ch] text-balance font-display text-[2.75rem] font-bold leading-[0.95] tracking-[-0.045em] text-fg sm:text-6xl lg:text-[5.25rem]"
          />
          <p className="mt-5 max-w-[46ch] text-base leading-relaxed text-fg/80 sm:text-lg">Slide frozen tiles together until they fuse into 2048. Every merge cracks a little more ice.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Magnetic>
              <Link href="#play" data-testid="hero-play" className={buttonClasses("primary", "lg", "pl-5")}>
                <Icon name="play" size={18} />
                Play now
              </Link>
            </Magnetic>
            <Link href="#cards" className={buttonClasses("quiet", "lg", "bg-ink/40")}>
              Browse games
            </Link>
          </div>
        </div>
      </section>

      <LabSection id="cards" title="Game cards: pointer spotlight" note="Mouse/pen only. A frost rim catches the light where the pointer is; touch, coarse pointers and reduced motion get the plain card. One delegated listener per page.">
        <ul className="grid grid-cols-2 gap-x-4 gap-y-7 sm:gap-x-5 md:grid-cols-3 xl:grid-cols-4" data-testid="card-grid">
          {GAMES.map((g, i) => (
            <li key={g.slug}>
              <LabCard game={g} testId={i === 0 ? "spot-card" : undefined} />
            </li>
          ))}
        </ul>
      </LabSection>

      <LabSection id="favorite" title="Favorite: spark on add" note="Answers the action: eight ember splinters when a game is added to favorites, nothing on remove, nothing with reduced motion.">
        <SparkFavoriteDemo />
      </LabSection>

      {/* Spacer so the next sections start below the fold at 1280x800 and 390x844. */}
      <div aria-hidden className="h-[110vh]" />

      <LabSection id="below" title="Below the fold: settle-in and count-up" note="Items that start below the fold settle in once, with a capped stagger. Play counts count up once when they scroll into view; numbers already on screen never animate.">
        <p className="mb-6 text-sm text-muted">
          Total plays this month: <CountUp value={300_570} format="plain" className="font-semibold text-fg" />
        </p>
        <RevealGroup as="ul" className="grid grid-cols-2 gap-x-4 gap-y-7 sm:gap-x-5 md:grid-cols-3 xl:grid-cols-4" aria-label="More games">
          {[...GAMES, ...GAMES].map((g, i) => (
            <li key={`${g.slug}-${i}`} data-testid="reveal-item">
              <LabCard game={g} />
            </li>
          ))}
        </RevealGroup>
      </LabSection>
    </main>
  );
}
