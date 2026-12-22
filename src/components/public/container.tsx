import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";

export const containerClass = "mx-auto w-full max-w-[90rem] px-4 sm:px-6 lg:px-10";

export function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx(containerClass, className)}>{children}</div>;
}

/** Page title block used by listing and static pages. */
export function PageHeading({ title, description, children }: { title: string; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 pb-8 pt-10 sm:pt-14">
      {children}
      <h1 className="max-w-[20ch] text-balance font-display text-4xl font-bold leading-[1.02] tracking-[-0.04em] text-fg sm:text-5xl">{title}</h1>
      {description ? <div className="max-w-[62ch] text-base leading-relaxed text-muted">{description}</div> : null}
    </div>
  );
}
