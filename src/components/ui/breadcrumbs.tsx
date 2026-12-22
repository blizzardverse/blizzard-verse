import Link from "next/link";
import { cx } from "./cx";
import { Icon } from "./icons";
import { safeHref } from "@/lib/security/safe-navigation";

export interface Crumb {
  label: string;
  href?: string;
}

export function Breadcrumbs({ items, className }: { items: Crumb[]; className?: string }) {
  return (
    <nav aria-label="Breadcrumb" className={cx("text-sm", className)}>
      <ol className="flex flex-wrap items-center gap-1 text-muted">
        {items.map((c, i) => {
          const last = i === items.length - 1;
          const href = c.href ? safeHref(c.href, { externalHosts: [], allowFragment: false }) : null;
          return (
            <li key={`${c.label}-${i}`} className="flex min-w-0 items-center gap-1">
              {href && !last ? (
                <Link href={href} className="rounded-[3px] hover:text-fg hover:underline hover:underline-offset-4">
                  {c.label}
                </Link>
              ) : (
                <span aria-current={last ? "page" : undefined} className={cx("truncate", last && "text-fg")}>
                  {c.label}
                </span>
              )}
              {!last ? <Icon name="chevron-right" size={14} className="text-faint" /> : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
