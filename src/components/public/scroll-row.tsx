"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { IconButton } from "@/components/ui/button";

/**
 * Horizontal snap row. Touch/trackpad scroll everywhere; on pointer-fine
 * screens, arrow buttons page by the visible width and disable at the ends.
 */
export function ScrollRow({ children, label, header }: { children: ReactNode; label: string; header: ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setEdges({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, []);

  function page(dir: 1 | -1) {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduce";
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: reduce ? "auto" : "smooth" });
  }

  return (
    <div>
      <div className="mb-4 flex items-end justify-between gap-4">
        <div className="min-w-0 flex-1">{header}</div>
        <div className="hidden shrink-0 gap-1 [@media(pointer:fine)]:flex">
          <IconButton icon="chevron-left" label={`Scroll ${label} back`} variant="quiet" size="sm" onClick={() => page(-1)} disabled={edges.start} />
          <IconButton icon="chevron-right" label={`Scroll ${label} forward`} variant="quiet" size="sm" onClick={() => page(1)} disabled={edges.end} />
        </div>
      </div>
      <ul
        ref={ref}
        aria-label={label}
        className="scrollbar-none -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:-mx-10 lg:scroll-px-10 lg:px-10 [&>li]:w-[68%] [&>li]:shrink-0 [&>li]:snap-start sm:[&>li]:w-[40%] md:[&>li]:w-[30%] lg:[&>li]:w-[calc((100%-3*1rem)/4)] 2xl:[&>li]:w-[calc((100%-4*1rem)/5)]"
      >
        {children}
      </ul>
    </div>
  );
}
