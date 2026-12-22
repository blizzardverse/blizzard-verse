"use client";
/**
 * CountUp: a real statistic (e.g. play count) that counts up once when it
 * scrolls into view.
 *
 * Adapted from React Bits "CountUp" (https://github.com/DavidHDev/react-bits,
 * src/ts-tailwind/TextAnimations/CountUp). Copyright (c) 2026 David Haz.
 * MIT + Commons Clause License Condition v1.0: used as part of BlizzardVerse,
 * not redistributed as a component. Full notice: THIRD_PARTY_NOTICES.md.
 *
 * Changes from the original: no `motion` dependency (requestAnimationFrame +
 * IntersectionObserver); SSR and no-JS render the final value; numbers that
 * are already on screen at hydration never animate (no "final → 0 → final"
 * flash); a hidden ghost of the final string reserves the width (no layout
 * shift); screen readers get only the final value; roll mode, hover replay
 * and easing presets removed.
 */
import { useEffect, useRef, useState } from "react";
import { formatCount, formatNumber } from "@/lib/format";
import { countDuration, countValue } from "./lib";
import { motionAllowedNow } from "./use-motion";

export interface CountUpProps {
  value: number;
  /** "compact" → 12.3K (formatCount), "plain" → 12,345 (formatNumber). */
  format?: "compact" | "plain";
  /** Text after the number, e.g. " plays". Included in the reserved width. */
  suffix?: string;
  className?: string;
}

export function CountUp({ value, format = "compact", suffix = "", className }: CountUpProps) {
  const fmt = format === "compact" ? formatCount : formatNumber;
  const final = `${fmt(value)}${suffix}`;
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState<string>(final);

  useEffect(() => {
    const el = ref.current;
    const duration = countDuration(value);
    if (!el || duration === 0 || !motionAllowedNow()) return;
    const r = el.getBoundingClientRect();
    const onScreen = r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
    if (onScreen) return; // the visitor has already read it: never animate a visible number

    let raf = 0;
    const start = () => {
      const t0 = performance.now();
      const tick = (now: number) => {
        const v = countValue(0, value, now - t0, duration);
        setShown(`${fmt(v)}${suffix}`);
        if (v !== value) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          start();
        }
      },
      { threshold: 0.6 },
    );
    // Off screen, so this is invisible; it becomes the count's starting frame.
    setShown(`${fmt(0)}${suffix}`);
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
      setShown(final);
    };
    // `fmt` is derived from `format`; `final` from value/format/suffix.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, format, suffix]);

  return (
    <span ref={ref} className={`inline-grid tabular-nums ${className ?? ""}`} data-count-up={value}>
      <span className="sr-only">{final}</span>
      <span aria-hidden="true" className="invisible [grid-area:1/1]">
        {final}
      </span>
      <span aria-hidden="true" className="[grid-area:1/1]">
        {shown}
      </span>
    </span>
  );
}
