"use client";
import { useEffect, useRef } from "react";
import type { RewardPromptState } from "@/lib/monetization/hooks";
import { Ico } from "./icons";

/** Asked before a rewarded ad. The ad runs only after "Watch the ad"; Escape or "No thanks" goes back to the game. */
export function RewardAsk({ prompt }: { prompt: RewardPromptState }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div ref={ref} className="ask" role="dialog" aria-modal="true" aria-labelledby="ask-t" aria-describedby="ask-d" tabIndex={-1} data-testid="reward-prompt" onKeyDown={(e) => { if (e.key === "Escape") prompt.decline(); }}>
      <div>
        <h2 id="ask-t">{prompt.label}?</h2>
        <p id="ask-d">Watch a short ad to the end and it’s yours. You can also carry on without it.</p>
        <div className="ask-row">
          <button type="button" className="btn small snow" onClick={prompt.decline}>No thanks</button>
          <button type="button" className="btn small" onClick={prompt.accept}><Ico name="play" /> Watch the ad</button>
        </div>
      </div>
    </div>
  );
}
