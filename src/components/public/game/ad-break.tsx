"use client";
import { useEffect, useState } from "react";
import type { AdSlotDTO } from "@/types/dto";
import { AdSlot } from "../ad-slot";
import { Button } from "@/components/ui/button";

/**
 * Pre-game ad break: clearly labeled, with a visible countdown before the
 * skip control becomes active. The control says what it does ("Skip ad");
 * there is never a play-styled button inside the ad.
 */
export function AdBreak({ ad, onDone }: { ad: AdSlotDTO; onDone: () => void }) {
  const total = Math.max(0, Math.min(30, Math.round(ad.skipAfterSeconds)));
  const [left, setLeft] = useState(total);

  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 bg-ink p-4">
      <AdSlot ad={ad} className="w-full" />
      <Button variant="quiet" size="sm" onClick={onDone} disabled={left > 0} aria-live="polite">
        {left > 0 ? `Skip ad in ${left}` : "Skip ad"}
      </Button>
    </div>
  );
}
