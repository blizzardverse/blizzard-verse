"use client";
/**
 * sparkBurst(): a small ring of ice splinters that flies out of a control when
 * the visitor confirms something (e.g. adds a favorite). Answers an action;
 * never plays on its own.
 *
 * Adapted from React Bits "ClickSpark" (https://github.com/DavidHDev/react-bits,
 * src/ts-tailwind/Animations/ClickSpark). Copyright (c) 2026 David Haz.
 * MIT + Commons Clause License Condition v1.0: used as part of BlizzardVerse,
 * not redistributed as a component. Full notice: THIRD_PARTY_NOTICES.md.
 *
 * Changes from the original: no canvas and no wrapper element: a short-lived,
 * fixed-position, aria-hidden, pointer-events:none layer of 8 spans animated
 * with the Web Animations API (compositor transforms only) and removed when
 * done; nothing is injected as HTML; no-op under reduced motion; at most a few
 * bursts alive at once.
 */
import { EASE_OUT_SOFT, sparkVectors } from "./lib";
import { motionAllowedNow } from "./use-motion";

export interface SparkOptions {
  /** Any CSS color; defaults to the ember token. */
  color?: string;
  count?: number;
  /** px the splinters travel. */
  radius?: number;
  duration?: number;
}

const MAX_ALIVE = 4;
let alive = 0;

export function sparkBurst(origin: Element | null, opts: SparkOptions = {}): void {
  if (!origin || typeof document === "undefined" || !motionAllowedNow() || alive >= MAX_ALIVE) return;
  const { color = "var(--color-ember)", count = 8, radius = 26, duration = 520 } = opts;
  const r = origin.getBoundingClientRect();
  // Burst from the icon side of a button (first 2.25rem) rather than the text centre.
  const cx = r.left + Math.min(r.width / 2, 22);
  const cy = r.top + r.height / 2;

  const layer = document.createElement("span");
  layer.setAttribute("aria-hidden", "true");
  layer.dataset.sparkBurst = "";
  Object.assign(layer.style, { position: "fixed", left: `${cx}px`, top: `${cy}px`, width: "0", height: "0", pointerEvents: "none", zIndex: "60" });

  const runs: Promise<unknown>[] = [];
  for (const v of sparkVectors(count, radius, Math.round(cx + cy))) {
    const s = document.createElement("span");
    Object.assign(s.style, { position: "absolute", left: "-1px", top: "-4px", width: "2px", height: "8px", borderRadius: "1px", background: color });
    layer.append(s);
    const deg = (v.angle * 180) / Math.PI + 90;
    const dx = Math.cos(v.angle) * v.reach;
    const dy = Math.sin(v.angle) * v.reach;
    const anim = s.animate(
      [
        { transform: `translate(0,0) rotate(${deg}deg) scaleY(0.4)`, opacity: 1 },
        { transform: `translate(${dx * 0.7}px,${dy * 0.7}px) rotate(${deg}deg) scaleY(1)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${dx}px,${dy}px) rotate(${deg}deg) scaleY(0.2)`, opacity: 0 },
      ],
      { duration, easing: EASE_OUT_SOFT, fill: "forwards" },
    );
    runs.push(anim.finished.catch(() => undefined));
  }
  document.body.append(layer);
  alive++;
  void Promise.all(runs).finally(() => {
    layer.remove();
    alive--;
  });
}
