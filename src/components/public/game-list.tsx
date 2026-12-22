import Link from "next/link";
import type { AdSlotDTO, GameCardDTO, Paginated } from "@/types/dto";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/empty-state";
import { GameGrid } from "./game-card";
import { ImpressionTracker } from "./impressions";
import { AdSlot } from "./ad-slot";
import { pluralize } from "@/lib/format";

/** Paginated grid with result count, a mid-list ad slot and an empty state. */
export function GameList({ result, list, hrefFor, ad, empty }: { result: Paginated<GameCardDTO>; list: string; hrefFor: (page: number) => string; ad?: AdSlotDTO | null; empty: React.ReactNode }) {
  if (result.items.length === 0) return <>{empty}</>;
  const head = result.items.slice(0, 12);
  const tail = result.items.slice(12);
  return (
    <div className="flex flex-col gap-10">
      <p className="text-sm text-muted" aria-live="polite">
        {pluralize(result.total, "game")}
        {result.totalPages > 1 ? `, page ${result.page} of ${result.totalPages}` : ""}
      </p>
      <ImpressionTracker list={list} className="flex flex-col gap-10">
        <GameGrid games={head} headingLevel={2} />
        {/* Between rows (after the first 12 cards), only when more games follow: never after every card, never trailing. */}
        {ad && tail.length ? <AdSlot ad={ad} /> : null}
        {tail.length ? <GameGrid games={tail} headingLevel={2} /> : null}
      </ImpressionTracker>
      <Pagination page={result.page} totalPages={result.totalPages} hrefFor={hrefFor} />
    </div>
  );
}

export function NoGames({ resetHref }: { resetHref: string }) {
  return (
    <EmptyState
      title="No games match these filters"
      description="Try a different device or remove a filter to see more games."
      icon="grid"
      action={
        <Link href={resetHref} className="text-sm font-medium text-frost underline underline-offset-4">
          Clear filters
        </Link>
      }
    />
  );
}
