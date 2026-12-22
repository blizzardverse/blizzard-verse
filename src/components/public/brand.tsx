import { cx } from "@/components/ui/cx";

/**
 * BlizzardVerse mark: a six-armed snow crystal whose hub is a controller
 * D-pad. Drawn on a 32 grid with even strokes so it holds up at 16px.
 */
export function BrandMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden className={cx("shrink-0", className)}>
      <g stroke="currentColor" strokeWidth="2.25" strokeLinecap="round">
        <path d="M16 2.5v6M16 23.5v6" />
        <path d="M4.3 9.25l5.2 3M22.5 19.75l5.2 3" />
        <path d="M4.3 22.75l5.2-3M22.5 12.25l5.2-3" />
        <path d="M16 2.5l-2.4 2.4M16 2.5l2.4 2.4M16 29.5l-2.4-2.4M16 29.5l2.4-2.4" />
      </g>
      <path
        d="M14 10.75h4v3.25h3.25v4H18v3.25h-4V18h-3.25v-4H14v-3.25Z"
        className="fill-frost"
      />
    </svg>
  );
}

/** Wordmark built from site settings: logoText (short) or brandName. */
export function Wordmark({ text, className }: { text: string; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2.5 text-fg", className)}>
      <BrandMark />
      <span className="font-display text-[1.1875rem] font-bold leading-none tracking-[-0.035em]">{text}</span>
    </span>
  );
}
