"use client";
import type { BannerDTO } from "@/types/dto";
import { useDismissed, useHydrated } from "@/lib/client/hooks";
import { dismissedStore } from "@/lib/client/storage";
import { Icon } from "@/components/ui/icons";
import { SafeLink } from "@/components/ui/safe-link";

/** Site-wide announcement; dismissal is remembered per banner id. */
export function AnnouncementBanner({ banner }: { banner: BannerDTO }) {
  const dismissed = useDismissed();
  const hydrated = useHydrated();
  if (hydrated && banner.dismissible && dismissed.includes(banner.id)) return null;

  const link =
    banner.linkHref && banner.linkLabel ? (
      <SafeLink href={banner.linkHref} className="font-semibold text-fg underline decoration-frost underline-offset-4" invalid={null}>
        {banner.linkLabel}
      </SafeLink>
    ) : null;

  return (
    <aside aria-label="Announcement" className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-[90rem] items-center gap-3 px-4 py-2.5 text-sm sm:px-6 lg:px-10">
        <span aria-hidden className="h-4 w-1 shrink-0 rounded-full bg-frost" />
        <p className="min-w-0 flex-1 text-fg/85">
          {banner.message} {link}
        </p>
        {banner.dismissible ? (
          <button
            type="button"
            onClick={() => dismissedStore.update((prev) => [banner.id, ...prev.filter((id) => id !== banner.id)].slice(0, 50))}
            aria-label="Dismiss announcement"
            className="-mr-1 grid size-8 shrink-0 place-items-center rounded-sm text-muted hover:bg-raised hover:text-fg"
          >
            <Icon name="close" size={16} />
          </button>
        ) : null}
      </div>
    </aside>
  );
}
