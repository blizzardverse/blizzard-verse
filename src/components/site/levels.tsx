"use client";
import { useState } from "react";

const LEVELS = [
  { id: "low", name: "Low", text: "Flat, clean lighting and a lighter world. Made for older phones, so the game stays quick." },
  { id: "medium", name: "Medium", text: "Soft shadows, reflections and more scenery. The sweet spot for most phones and laptops." },
  { id: "high", name: "High", text: "Full shadows, glow, ambient shading and the sharpest picture. For anything with a proper graphics chip." },
] as const;

/** The same moment of the same game on Low, Medium and High. Real frames, not mock-ups. */
export function Levels({ slug, title }: { slug: string; title: string }) {
  const [at, setAt] = useState(2);
  const now = LEVELS[at] ?? LEVELS[2];
  return (
    <div className="levels">
      <div className="levels-view" data-at={at}>
        {LEVELS.map((l, i) => (
          // eslint-disable-next-line @next/next/no-img-element -- pre-sized AVIF files, no optimizer needed
          <img key={l.id} src={`/art/levels/${slug}-${l.id}.avif`} alt={i === at ? `${title} on ${l.name}` : ""} aria-hidden={i !== at} width={1280} height={720} loading="lazy" decoding="async" data-on={i <= at} draggable={false} />
        ))}
      </div>
      <div className="levels-side">
        <div className="dial" role="radiogroup" aria-label="Graphics level" style={{ "--at": at } as React.CSSProperties}>
          {LEVELS.map((l, i) => (
            <button key={l.id} type="button" role="radio" aria-checked={i === at} tabIndex={i === at ? 0 : -1} onClick={() => setAt(i)}
              onKeyDown={(e) => {
                const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
                if (!d) return;
                e.preventDefault();
                const n = Math.min(2, Math.max(0, at + d));
                setAt(n);
                (e.currentTarget.parentElement?.children[n] as HTMLElement | undefined)?.focus();
              }}>
              {l.name}
            </button>
          ))}
        </div>
        <p aria-live="polite">{now.text}</p>
      </div>
    </div>
  );
}
