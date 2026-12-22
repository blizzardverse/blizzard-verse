"use client";
/**
 * RevealText: a heading whose words settle out of a frost blur, one after
 * another, once, on first paint.
 *
 * Adapted from React Bits "BlurText" (https://github.com/DavidHDev/react-bits,
 * src/ts-tailwind/TextAnimations/BlurText). Copyright (c) 2026 David Haz.
 * MIT + Commons Clause License Condition v1.0: used as part of BlizzardVerse,
 * not redistributed as a component. Full notice: THIRD_PARTY_NOTICES.md.
 *
 * Changes from the original: no `motion` dependency (pure CSS keyframes in
 * motion.module.css, so it runs before hydration and costs no JS on the main
 * thread); words stay real text inside the heading (no sr-only duplicate, no
 * aria-hidden pieces), so the accessible name and SEO text are unchanged; the
 * start state is never fully transparent (LCP-safe); hover/click/loop
 * triggers removed. Reduced motion: CSS media query + the site preference;
 * if the site preference is only known after hydration, running animations
 * are finished immediately.
 */
import { useEffect, useRef, type CSSProperties, type ElementType, type ReactNode } from "react";
import { motionAllowedNow } from "./use-motion";
import styles from "./motion.module.css";

export interface RevealTextProps {
  /** Plain text to reveal word by word. */
  text: string;
  as?: ElementType;
  id?: string;
  className?: string;
  /** Extra delay before the first word, ms. */
  delay?: number;
  /** Rendered after the words (e.g. a visually hidden suffix). Not animated. */
  children?: ReactNode;
}

export function RevealText({ text, as: Tag = "span", id, className, delay = 0, children }: RevealTextProps) {
  const ref = useRef<HTMLElement>(null);
  const words = text.split(/\s+/).filter(Boolean);

  useEffect(() => {
    const el = ref.current;
    if (!el || motionAllowedNow() || typeof el.getAnimations !== "function") return;
    // The site-level "reduce motion" preference lives in localStorage and is only known now: jump to the end state.
    for (const a of el.getAnimations({ subtree: true })) a.finish();
  }, []);

  return (
    <Tag ref={ref} id={id} className={className} data-motion-reveal="">
      {words.map((w, i) => (
        <span key={`${i}-${w}`}>
          <span className={styles.word} style={{ "--bv-i": i, "--bv-delay": `${delay}ms` } as CSSProperties}>
            {w}
          </span>
          {i < words.length - 1 ? " " : null}
        </span>
      ))}
      {children}
    </Tag>
  );
}
