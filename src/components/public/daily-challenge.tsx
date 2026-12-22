"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { DailyChallengeDTO } from "@/types/dto";
import { fetchDailyChallenge } from "@/lib/client/games";
import { isAbortError } from "@/lib/client/api";
import { buttonClasses } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { GameThumb } from "./game-card";
import { formatDate } from "@/lib/format";

/** Today's challenge from GET /api/v1/daily-challenge. Hidden when there is none or the request fails. */
export function DailyChallengeCard() {
  const [state, setState] = useState<{ status: "loading" } | { status: "done"; data: DailyChallengeDTO | null }>({ status: "loading" });

  useEffect(() => {
    const ctrl = new AbortController();
    fetchDailyChallenge(ctrl.signal)
      .then((data) => setState({ status: "done", data }))
      .catch((err: unknown) => {
        if (!isAbortError(err)) setState({ status: "done", data: null });
      });
    return () => ctrl.abort();
  }, []);

  if (state.status === "loading") {
    return <Skeleton className="h-40 w-full rounded-lg" />;
  }
  const c = state.data;
  if (!c) return null;
  return (
    <section aria-labelledby="daily-title" className="grid items-center gap-6 rounded-lg border border-line bg-surface p-5 sm:grid-cols-[minmax(0,15rem)_1fr_auto] sm:p-6">
      <GameThumb game={c.game} sizes="(min-width:640px) 240px, 90vw" />
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-sm text-ember">
          <Icon name="calendar" size={16} />
          <span>
            Daily challenge <span className="text-muted">for {formatDate(`${c.date}T00:00:00Z`)}</span>
          </span>
        </p>
        <h2 id="daily-title" className="mt-2 text-2xl font-semibold tracking-[-0.03em] text-fg">
          {c.goal}
        </h2>
        <p className="mt-1 text-sm text-muted">
          In <span className="text-fg">{c.game.title}</span>. Resets at midnight UTC.
        </p>
      </div>
      <Link href={`/games/${c.game.slug}#play`} className={buttonClasses("primary", "md")}>
        <Icon name="play" size={16} />
        Take the challenge
      </Link>
    </section>
  );
}
