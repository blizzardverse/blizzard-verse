"use client";
import { useEffect, useRef } from "react";

/** Falling snow: three tiled layers the compositor slides on its own. Paused while off screen. */
export function Snowfall() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { el.dataset.off = String(!e?.isIntersecting); });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} className="fall" aria-hidden="true"><i /><i /><i /></div>;
}
