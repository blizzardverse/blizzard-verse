"use client";
/**
 * One delegated pointer listener that moves the spotlight on whichever
 * `[data-spotlight]` element is under a mouse/pen pointer (or inside the
 * hovered `[data-spotlight-scope]`, e.g. a card with a stretched link). Mount once per page
 * (the public layout or a page); cards stay server components.
 *
 * Adapted from React Bits "SpotlightCard" (https://github.com/DavidHDev/react-bits,
 * src/ts-tailwind/Components/SpotlightCard). Copyright (c) 2026 David Haz.
 * MIT + Commons Clause License Condition v1.0: used as part of BlizzardVerse,
 * not redistributed as a component. Full notice: THIRD_PARTY_NOTICES.md.
 *
 * Changes from the original: a single document listener instead of one rAF
 * loop + 4 global listeners per card; at most one style write per frame; no
 * listener at all on touch, coarse pointers or reduced motion; no ambient
 * drift, grain or press flare.
 */
import { useEffect } from "react";
import { usePointerMotion } from "./use-motion";

const ON = "data-spot-on";

export function SpotlightField() {
  const enabled = usePointerMotion();

  useEffect(() => {
    if (!enabled) return;
    let current: HTMLElement | null = null;
    let raf = 0;
    let px = 0;
    let py = 0;

    const clear = () => {
      current?.removeAttribute(ON);
      current = null;
    };
    const paint = () => {
      raf = 0;
      if (!current) return;
      const r = current.getBoundingClientRect();
      current.style.setProperty("--bv-spot-x", `${(px - r.left).toFixed(1)}px`);
      current.style.setProperty("--bv-spot-y", `${(py - r.top).toFixed(1)}px`);
      current.setAttribute(ON, "");
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      // Cards use a stretched link (::after over the whole card), so the pointer is usually over the
      // link, not the art: fall back to the spotlight inside the nearest [data-spotlight-scope].
      const el = e.target instanceof Element ? e.target : null;
      const target = el ? (el.closest<HTMLElement>("[data-spotlight]") ?? el.closest("[data-spotlight-scope]")?.querySelector<HTMLElement>("[data-spotlight]") ?? null) : null;
      if (target !== current) clear();
      if (!target) return;
      current = target;
      px = e.clientX;
      py = e.clientY;
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const onLeave = (e: PointerEvent) => {
      if (!e.relatedTarget) clear();
    };

    document.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerout", onLeave, { passive: true });
    window.addEventListener("blur", clear);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerout", onLeave);
      window.removeEventListener("blur", clear);
      clear();
    };
  }, [enabled]);

  return null;
}
