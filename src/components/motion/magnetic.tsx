"use client";
/**
 * Magnetic: the wrapped control leans a few pixels toward a nearby mouse
 * pointer and springs back when it leaves. For the one primary action on a
 * screen (Play), never for every button.
 *
 * Adapted from React Bits "Magnet" (https://github.com/DavidHDev/react-bits,
 * src/ts-tailwind/Animations/Magnet). Copyright (c) 2026 David Haz.
 * MIT + Commons Clause License Condition v1.0: used as part of BlizzardVerse,
 * not redistributed as a component. Full notice: THIRD_PARTY_NOTICES.md.
 *
 * Changes from the original: pull is capped (default 6px) and has no tilt or
 * scale; the rAF loop only runs while the spring is moving; touch, coarse
 * pointers and reduced motion get a plain wrapper with no listeners. The
 * transform is on a wrapper span, so the hit area and layout never change.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { magnetOffset, springAtRest, springStep, type SpringState } from "./lib";
import { usePointerMotion } from "./use-motion";

export interface MagneticProps {
  children: ReactNode;
  /** px outside the element where the pull starts. */
  padding?: number;
  /** Larger = weaker pull (pointer distance / strength). */
  strength?: number;
  /** Hard cap in px. */
  max?: number;
  /** e.g. a disabled button: no pull. */
  disabled?: boolean;
  className?: string;
}

export function Magnetic({ children, padding = 28, strength = 7, max = 6, disabled = false, className }: MagneticProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const enabled = usePointerMotion() && !disabled;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    let sx: SpringState = { x: 0, v: 0 };
    let sy: SpringState = { x: 0, v: 0 };
    let target = { x: 0, y: 0 };
    let raf = 0;
    let last = 0;

    const tick = (now: number) => {
      const dt = last ? (now - last) / 1000 : 1 / 60;
      last = now;
      sx = springStep(sx, target.x, dt);
      sy = springStep(sy, target.y, dt);
      const rest = springAtRest(sx, target.x) && springAtRest(sy, target.y);
      if (rest) {
        sx = { x: target.x, v: 0 };
        sy = { x: target.y, v: 0 };
      }
      el.style.transform = sx.x === 0 && sy.x === 0 ? "" : `translate3d(${sx.x.toFixed(2)}px, ${sy.x.toFixed(2)}px, 0)`;
      raf = rest ? 0 : requestAnimationFrame(tick);
    };
    const wake = () => {
      if (raf) return;
      last = 0;
      raf = requestAnimationFrame(tick);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const r = el.getBoundingClientRect();
      const next = magnetOffset(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), r.width / 2, r.height / 2, padding, strength, max);
      if (next.x !== target.x || next.y !== target.y) {
        target = next;
        wake();
      }
    };
    const reset = () => {
      target = { x: 0, y: 0 };
      wake();
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", reset);
    window.addEventListener("blur", reset);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", reset);
      window.removeEventListener("blur", reset);
      el.style.transform = "";
    };
  }, [enabled, padding, strength, max]);

  return (
    <span ref={ref} className={`inline-flex ${className ?? ""}`} data-magnetic="">
      {children}
    </span>
  );
}
