import Link from "next/link";
import Image from "next/image";
import type { DeviceDTO, GameCardDTO } from "@/types/dto";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icons";
import { formatCount, formatRating } from "@/lib/format";
import { SpotlightLayer, spotlightAttrs, spotlightScopeAttrs } from "@/components/motion/spotlight-layer";
import { RevealGroup } from "@/components/motion/reveal-group";

export function GameThumb({ game, sizes, priority, className }: { game: Pick<GameCardDTO, "title" | "thumbnail">; sizes: string; priority?: boolean; className?: string }) {
  return (
    // Spotlight (mouse only, see docs/UI-MOTION.md): moved by the page's single <SpotlightField />.
    <div {...spotlightAttrs} className={cx("relative isolate aspect-video overflow-hidden rounded-md bg-raised", className)}>
      {game.thumbnail ? (
        <Image
          src={game.thumbnail}
          alt={`${game.title} cover art`}
          fill
          sizes={sizes}
          priority={priority}
          className="object-cover transition-transform duration-300 ease-[var(--ease-out-soft)] group-hover:scale-[1.035]"
        />
      ) : (
        <div className="absolute inset-0 grid place-items-center text-faint">
          <Icon name="cat-default" size={36} />
        </div>
      )}
      <div aria-hidden className="absolute inset-0 rounded-md ring-1 ring-inset ring-fg/5" />
      <SpotlightLayer />
    </div>
  );
}

export function RatingInline({ rating }: { rating: GameCardDTO["rating"] }) {
  if (!rating) return null;
  return (
    <span className="inline-flex items-center gap-1 text-ember" aria-label={`Rated ${formatRating(rating.average)} out of 5 from ${rating.count} ratings`}>
      <Icon name="star-filled" size={13} />
      <span className="tabular-nums">{formatRating(rating.average)}</span>
    </span>
  );
}

export function DeviceIcons({ devices, size = 15 }: { devices: DeviceDTO[]; size?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-faint" aria-label={`Plays on ${devices.join(", ")}`}>
      {devices.map((d) => (
        <Icon key={d} name={d} size={size} />
      ))}
    </span>
  );
}

const sizesFor = {
  row: "(min-width: 1280px) 300px, (min-width: 768px) 30vw, 70vw",
  grid: "(min-width: 1280px) 22vw, (min-width: 768px) 30vw, 46vw",
  large: "(min-width: 1024px) 44vw, 92vw",
};

/**
 * Game card: 16:9 art, title, one quiet meta line. The whole card is a
 * single link; data attributes feed the impression tracker.
 */
export function GameCard({ game, layout = "grid", priority, headingLevel = 3 }: { game: GameCardDTO; layout?: "row" | "grid" | "large"; priority?: boolean; headingLevel?: 2 | 3 | 4 }) {
  const H = `h${headingLevel}` as const;
  return (
    <article data-impression={game.slug} {...spotlightScopeAttrs} className="group relative flex flex-col gap-2.5">
      <GameThumb game={game} sizes={sizesFor[layout]} priority={priority} />
      {game.isNew ? (
        <span className="absolute left-2.5 top-2.5 rounded-[4px] bg-ink/85 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-ember">New</span>
      ) : null}
      <div className="flex min-w-0 flex-col gap-1">
        <H className={cx("truncate font-display font-semibold tracking-[-0.015em] text-fg", layout === "large" ? "text-lg" : "text-[0.9375rem]")}>
          <Link href={`/games/${game.slug}`} className="outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:outline-2 focus-visible:after:outline-offset-4 focus-visible:after:outline-frost">
            {game.title}
          </Link>
        </H>
        {layout === "large" && game.shortDescription ? <p className="line-clamp-2 text-sm text-muted">{game.shortDescription}</p> : null}
        <p className="flex items-center gap-3 text-xs text-muted">
          {game.category ? <span className="truncate">{game.category.name}</span> : null}
          <RatingInline rating={game.rating} />
          {game.plays > 0 ? <span className="tabular-nums">{formatCount(game.plays)} plays</span> : null}
        </p>
      </div>
    </article>
  );
}

/** Grid of cards. Items below the fold at load settle in once when scrolled to (RevealGroup; static with reduced motion). */
export function GameGrid({ games, layout = "grid", headingLevel = 3 }: { games: GameCardDTO[]; layout?: "grid" | "large"; headingLevel?: 2 | 3 | 4 }) {
  return (
    <RevealGroup
      as="ul"
      className={cx(
        "grid gap-x-4 gap-y-7 sm:gap-x-5",
        layout === "large" ? "grid-cols-1 md:grid-cols-2" : "grid-cols-2 md:grid-cols-3 xl:grid-cols-4",
      )}
    >
      {games.map((g) => (
        <li key={g.id}>
          <GameCard game={g} layout={layout} headingLevel={headingLevel} />
        </li>
      ))}
    </RevealGroup>
  );
}
