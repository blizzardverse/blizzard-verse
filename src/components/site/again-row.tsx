"use client";
import { useMemo } from "react";
import { useHydrated, useRecent } from "@/lib/client/hooks";
import { Globe, type GlobeGame } from "./globe";

/** What you played last, on this device only. Renders nothing for a first-time visitor. */
export function AgainRow({ games }: { games: GlobeGame[] }) {
  const recent = useRecent(), ready = useHydrated();
  const by = useMemo(() => new Map(games.map((g) => [g.slug, g])), [games]);
  const list = recent.flatMap((r) => by.get(r.slug) ?? []).slice(0, 8);
  if (!ready || list.length === 0) return null;
  return (
    <section className="again" aria-labelledby="again-h">
      <h2 id="again-h">Where you left off</h2>
      <ul className="hive">{list.map((g) => <li key={g.slug}><Globe game={g} small /></li>)}</ul>
    </section>
  );
}
