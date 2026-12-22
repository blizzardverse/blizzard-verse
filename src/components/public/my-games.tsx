"use client";
import { useEffect, useState } from "react";
import type { GameCardDTO } from "@/types/dto";
import type { GameRef } from "@/lib/client/storage";
import { fetchGamesByIds } from "@/lib/client/games";
import { isAbortError } from "@/lib/client/api";
import { useFavorites, useHydrated, useRecent } from "@/lib/client/hooks";
import { CardSkeleton } from "@/components/ui/skeleton";
import { GameCard } from "./game-card";
import { ScrollRow } from "./scroll-row";
import { SectionHeader } from "./section-header";
import { Container } from "./container";

/** Hydrates locally stored game refs into cards via POST /api/v1/games/by-ids. */
export function useHydratedGames(refs: GameRef[]): { games: GameCardDTO[]; loading: boolean; error: boolean } {
  const key = refs.map((r) => r.id).join(",");
  const [state, setState] = useState<{ key: string; games: GameCardDTO[]; error: boolean } | null>(null);

  useEffect(() => {
    if (!key) return;
    const ctrl = new AbortController();
    fetchGamesByIds(key.split(","), ctrl.signal)
      .then((games) => setState({ key, games, error: false }))
      .catch((err: unknown) => {
        if (!isAbortError(err)) setState({ key, games: [], error: true });
      });
    return () => ctrl.abort();
  }, [key]);

  if (!key) return { games: [], loading: false, error: false };
  if (!state || state.key !== key) return { games: state?.games ?? [], loading: true, error: false };
  return { games: state.games, loading: false, error: state.error };
}

function Shelf({ title, refs, ctaHref, id }: { title: string; refs: GameRef[]; ctaHref: string; id: string }) {
  const { games, loading } = useHydratedGames(refs.slice(0, 12));
  if (!loading && games.length === 0) return null;
  return (
    <section aria-labelledby={id}>
      <ScrollRow label={title} header={<SectionHeader id={id} title={title} ctaHref={ctaHref} ctaLabel="See all" />}>
        {loading && games.length === 0
          ? Array.from({ length: Math.min(refs.length, 4) }, (_, i) => (
              <li key={i}>
                <CardSkeleton />
              </li>
            ))
          : games.map((g) => (
              <li key={g.id}>
                <GameCard game={g} layout="row" />
              </li>
            ))}
      </ScrollRow>
    </section>
  );
}

/** Homepage shelves for this browser's recently played and favorite games. Renders nothing for new visitors. */
export function MyGamesShelves() {
  const hydrated = useHydrated();
  const recent = useRecent();
  const favorites = useFavorites();
  if (!hydrated || (!recent.length && !favorites.length)) return null;
  return (
    <Container className="flex flex-col gap-12">
      {recent.length ? <Shelf id="shelf-recent" title="Continue playing" refs={recent} ctaHref="/my#recent" /> : null}
      {favorites.length ? <Shelf id="shelf-favorites" title="Your favorites" refs={favorites} ctaHref="/my#favorites" /> : null}
    </Container>
  );
}
