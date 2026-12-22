"use client";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import type { RewardPromptState } from "@/lib/monetization/hooks";

/**
 * Our explicit confirmation for a rewarded ad (shown from Google's beforeReward).
 * The ad starts only if the player presses "Watch ad"; "No thanks" (or Escape)
 * continues the game without a reward. Nothing is pre-selected to avoid accidental starts.
 */
export function RewardPrompt({ prompt }: { prompt: RewardPromptState }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-labelledby="reward-title"
      aria-describedby="reward-desc"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") prompt.decline();
      }}
      className="absolute inset-0 z-20 flex items-center justify-center bg-ink/85 p-4 outline-none"
      data-testid="reward-prompt"
    >
      <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-md border border-line-strong bg-raised p-5 text-center">
        <p className="text-[0.6875rem] font-medium uppercase tracking-wide text-faint">Optional · Advertisement</p>
        <h3 id="reward-title" className="text-lg font-semibold text-fg">
          {prompt.label}?
        </h3>
        <p id="reward-desc" className="text-sm text-muted">
          Watch a short ad to get this reward. You only get it if the ad plays to the end. You can always continue without it.
        </p>
        <div className="flex gap-2">
          <Button variant="quiet" onClick={prompt.decline}>
            No thanks
          </Button>
          <Button variant="secondary" onClick={prompt.accept}>
            Watch ad
          </Button>
        </div>
      </div>
    </div>
  );
}
