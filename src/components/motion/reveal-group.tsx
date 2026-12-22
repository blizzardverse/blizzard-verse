"use client";
/**
 * RevealGroup: list items that are below the fold at load settle in (fade +
 * 10px rise, short stagger) the first time they scroll into view. Items that
 * are on screen at load are never touched, so nothing the visitor has already
 * seen flickers, and no-JS / reduced-motion visitors get the plain list.
 *
 * Adapted from React Bits "AnimatedList" / "AnimatedContent"
 * (https://github.com/DavidHDev/react-bits, src/ts-tailwind/Components/AnimatedList,
 * src/ts-tailwind/Animations/AnimatedContent). Copyright (c) 2026 David Haz.
 * MIT + Commons Clause License Condition v1.0: used as part of BlizzardVerse,
 * not redistributed as a component. Full notice: THIRD_PARTY_NOTICES.md.
 *
 * Changes from the originals: no gsap/ScrollTrigger and no `motion`: one
 * IntersectionObserver + Web Animations API on transform/opacity only (no
 * layout shift); items wait at most 7 steps; no scroll-linked selection,
 * keyboard navigation or gradients from AnimatedList (the list semantics stay
 * the caller's own <ul>/<ol>).
 */
import { useEffect, useRef, type ElementType, type ReactNode } from "react";
import { EASE_OUT_SOFT, staggerDelay } from "./lib";
import { motionAllowedNow } from "./use-motion";

export interface RevealGroupProps {
  as?: ElementType;
  className?: string;
  children: ReactNode;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}

export function RevealGroup({ as: Tag = "ul", className, children, ...aria }: RevealGroupProps) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root || !motionAllowedNow() || typeof Element.prototype.animate !== "function") return;
    const fold = window.innerHeight;
    const pending = new Set<HTMLElement>();
    for (const child of Array.from(root.children)) {
      if (child instanceof HTMLElement && child.getBoundingClientRect().top > fold) {
        child.style.opacity = "0";
        pending.add(child);
      }
    }
    if (!pending.size) return;

    const reveal = (items: HTMLElement[]) => {
      items.forEach((el, i) => {
        if (!pending.delete(el)) return;
        io.unobserve(el);
        el.style.opacity = "";
        el.animate(
          [
            { opacity: 0, transform: "translate3d(0, 10px, 0)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 480, delay: staggerDelay(i), easing: EASE_OUT_SOFT, fill: "backwards" },
        );
      });
    };
    const io = new IntersectionObserver(
      (entries) => {
        const hits = entries.filter((e) => e.isIntersecting).map((e) => e.target);
        reveal(Array.from(pending).filter((el) => hits.includes(el)));
      },
      { rootMargin: "0px 0px -6% 0px" },
    );
    pending.forEach((el) => io.observe(el));
    // Keyboard users must never land on an invisible item.
    const onFocus = (e: FocusEvent) => {
      const item = Array.from(pending).find((el) => e.target instanceof Node && el.contains(e.target));
      if (item) {
        pending.delete(item);
        io.unobserve(item);
        item.style.opacity = "";
      }
    };
    root.addEventListener("focusin", onFocus);

    return () => {
      io.disconnect();
      root.removeEventListener("focusin", onFocus);
      pending.forEach((el) => {
        el.style.opacity = "";
      });
    };
  }, []);

  return (
    <Tag ref={ref} className={className} {...aria}>
      {children}
    </Tag>
  );
}
