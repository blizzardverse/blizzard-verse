import Link from "next/link";
import { cx } from "./cx";
import { Icon } from "./icons";

/** Page numbers to show: first, last, current ±1, with gaps as null. */
export function pageWindow(page: number, total: number): Array<number | null> {
  const set = new Set([1, total, page - 1, page, page + 1].filter((p) => p >= 1 && p <= total));
  const pages = [...set].sort((a, b) => a - b);
  const out: Array<number | null> = [];
  pages.forEach((p, i) => {
    const prev = pages[i - 1];
    if (prev !== undefined && p - prev > 1) out.push(null);
    out.push(p);
  });
  return out;
}

const item = "inline-flex h-10 min-w-10 items-center justify-center rounded-sm px-3 text-sm transition-colors";

export function Pagination({ page, totalPages, hrefFor, className }: { page: number; totalPages: number; hrefFor: (p: number) => string; className?: string }) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Pagination" className={cx("flex items-center justify-center gap-1", className)}>
      {page > 1 ? (
        <Link href={hrefFor(page - 1)} rel="prev" className={cx(item, "gap-1 text-muted hover:bg-raised hover:text-fg")}>
          <Icon name="chevron-left" size={16} />
          <span>Previous</span>
        </Link>
      ) : null}
      <ol className="flex items-center gap-1">
        {pageWindow(page, totalPages).map((p, i) =>
          p === null ? (
            <li key={`gap-${i}`} aria-hidden className="px-1 text-faint">
              …
            </li>
          ) : (
            <li key={p}>
              <Link
                href={hrefFor(p)}
                aria-current={p === page ? "page" : undefined}
                aria-label={`Page ${p}`}
                className={cx(item, p === page ? "bg-fg font-semibold text-ink" : "text-muted hover:bg-raised hover:text-fg")}
              >
                {p}
              </Link>
            </li>
          ),
        )}
      </ol>
      {page < totalPages ? (
        <Link href={hrefFor(page + 1)} rel="next" className={cx(item, "gap-1 text-muted hover:bg-raised hover:text-fg")}>
          <span>Next</span>
          <Icon name="chevron-right" size={16} />
        </Link>
      ) : null}
    </nav>
  );
}
