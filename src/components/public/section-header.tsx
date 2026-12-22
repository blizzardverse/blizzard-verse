import { SafeLink } from "@/components/ui/safe-link";
import { Icon } from "@/components/ui/icons";

export function SectionHeader({ id, title, subtitle, ctaLabel, ctaHref }: { id?: string; title: string; subtitle?: string | null; ctaLabel?: string | null; ctaHref?: string | null }) {
  return (
    <div className="flex items-end justify-between gap-4">
      <div className="min-w-0">
        <h2 id={id} className="text-xl font-semibold tracking-[-0.025em] text-fg sm:text-2xl">
          {title}
        </h2>
        {subtitle ? <p className="mt-1 text-sm text-muted">{subtitle}</p> : null}
      </div>
      {ctaHref ? (
        <SafeLink href={ctaHref} invalid={null} className="group inline-flex shrink-0 items-center gap-1 rounded-sm text-sm font-medium text-muted hover:text-fg">
          {ctaLabel || "See all"}
          <span className="sr-only"> in {title}</span>
          <Icon name="chevron-right" size={16} className="transition-transform group-hover:translate-x-0.5" />
        </SafeLink>
      ) : null}
    </div>
  );
}
