"use client";
import { usePathname } from "next/navigation";
import type { NavItemDTO } from "@/types/dto";
import { cx } from "@/components/ui/cx";
import { SafeLink } from "@/components/ui/safe-link";

export function isActivePath(pathname: string, href: string): boolean {
  if (!href.startsWith("/")) return false;
  const path = href.split(/[?#]/)[0] ?? href;
  return path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(`${path}/`);
}

export function isExternal(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

export function NavLinks({ items, layout = "row", onNavigate }: { items: NavItemDTO[]; layout?: "row" | "column"; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <ul className={cx(layout === "row" ? "flex items-center gap-0.5" : "flex flex-col gap-0.5")}>
      {items.map((item) => {
        const active = isActivePath(pathname, item.href);
        const cls = cx(
          "relative flex items-center rounded-sm font-medium transition-colors",
          layout === "row" ? "h-9 px-3 text-sm" : "h-12 px-3 text-base",
          active ? "text-fg" : "text-muted hover:bg-raised hover:text-fg",
          active && layout === "row" && "after:absolute after:inset-x-3 after:-bottom-[13px] after:h-0.5 after:bg-frost",
          active && layout === "column" && "bg-raised",
        );
        return (
          <li key={`${item.href}-${item.label}`}>
            <SafeLink href={item.href} className={cls} aria-current={active ? "page" : undefined} onClick={onNavigate}>
              {item.label}
            </SafeLink>
          </li>
        );
      })}
    </ul>
  );
}
