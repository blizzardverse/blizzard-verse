"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import type { PlayerProps } from "./types";
import { track } from "@/lib/client/analytics";
import { Icon } from "@/components/ui/icons";
import { Spinner } from "@/components/ui/button";
import { parseAspectRatio } from "@/lib/client/bridge";
import { Magnetic } from "@/components/motion/magnetic";

// The player (bridge, iframe, ads) is only downloaded after the visitor presses Play.
const GamePlayer = dynamic(() => import("./game-player"), {
  ssr: false,
  loading: () => (
    <div className="grid aspect-video place-items-center rounded-lg border border-line bg-surface">
      <span className="flex items-center gap-3 text-sm text-muted">
        <Spinner className="text-frost" /> Preparing game
      </span>
    </div>
  ),
});

/** Click-to-play poster. Nothing from the game is loaded until the button is pressed. */
export function PlayerLauncher(props: PlayerProps) {
  const { game } = props;
  const [started, setStarted] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const ratio = parseAspectRatio(game.aspectRatio);
  const art = game.banner ?? game.thumbnail;

  // Deep link from "Play now" (#play) focuses the poster button.
  useEffect(() => {
    if (window.location.hash === "#play") buttonRef.current?.focus({ preventScroll: false });
  }, []);

  if (started) return <GamePlayer {...props} />;

  const disabled = !game.launch;
  return (
    <div
      className="group relative mx-auto overflow-hidden rounded-lg border border-line bg-surface"
      style={{ aspectRatio: ratio.w >= ratio.h ? `${ratio.w} / ${ratio.h}` : "16 / 9" }}
    >
      {art ? <Image src={art} alt={`${game.title} artwork`} fill priority sizes="(min-width:1280px) 900px, 100vw" className="object-cover" /> : null}
      <div aria-hidden className="absolute inset-0 bg-ink/55 transition-colors group-hover:bg-ink/45" />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-4">
        <Magnetic disabled={disabled}>
          <button
            ref={buttonRef}
            type="button"
            disabled={disabled}
            onClick={() => {
              track("game_launch", { gameSlug: game.slug, categorySlug: game.categorySlug ?? undefined });
              setStarted(true);
            }}
            className="inline-flex h-14 items-center gap-3 rounded-sm bg-frost pl-5 pr-7 text-lg font-semibold text-frost-ink transition-[background-color,transform] duration-150 hover:bg-frost-strong active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-raised disabled:text-muted"
          >
            <Icon name="play" size={22} />
            {disabled ? "Unavailable" : `Play ${game.title}`}
          </button>
        </Magnetic>
        {disabled ? <p className="text-sm text-fg/80">This game can&apos;t be launched right now.</p> : null}
      </div>
    </div>
  );
}
