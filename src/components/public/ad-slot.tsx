import Image from "next/image";
import type { AdSlotDTO, AdSlotKeyDTO } from "@/types/dto";
import { cx } from "@/components/ui/cx";
import { SafeLink } from "@/components/ui/safe-link";
import { AdsenseUnit } from "./adsense";

/** Reserved boxes per slot, so ads never shift layout. */
export const AD_BOX: Record<AdSlotKeyDTO, { className: string; width: number; height: number }> = {
  home_top: { className: "aspect-[320/100] w-full max-w-[728px] md:aspect-[728/90]", width: 728, height: 90 },
  home_mid: { className: "aspect-[320/100] w-full max-w-[728px] md:aspect-[728/90]", width: 728, height: 90 },
  games_list: { className: "aspect-[320/100] w-full max-w-[728px] md:aspect-[728/90]", width: 728, height: 90 },
  game_below: { className: "aspect-[320/100] w-full max-w-[728px] md:aspect-[728/90]", width: 728, height: 90 },
  game_sidebar: { className: "aspect-[300/250] w-full max-w-[300px]", width: 300, height: 250 },
  pre_game: { className: "aspect-[300/250] w-full max-w-[300px]", width: 300, height: 250 },
  post_game: { className: "aspect-[300/250] w-full max-w-[300px]", width: 300, height: 250 },
};

export function AdLabel() {
  return <span className="text-[0.6875rem] font-medium text-faint">Advertisement</span>;
}

/** Device toggles for house ads (CSS only; AdSense units check devices before requesting). */
function deviceClass(d: AdSlotDTO["devices"]): string | undefined {
  if (!d || (d.desktop && d.mobile)) return undefined;
  return d.desktop ? "max-md:hidden" : "md:hidden";
}

/**
 * Labeled ad slot: house creative (sponsored link) or an AdSense unit.
 * AdSense goes through src/components/monetization/ad-unit.tsx (single loader,
 * ads consent, device toggles, collapse when unfilled/blocked — never a blank box).
 */
export function AdSlot({ ad, className }: { ad: AdSlotDTO; className?: string }) {
  if (ad.provider === "preview") {
    const pbox = AD_BOX[ad.key];
    return (
      <aside aria-label="Ad space preview" className={cx("flex flex-col items-center gap-1.5", className)}>
        <AdLabel />
        <div className={cx("flex flex-col items-center justify-center gap-1 rounded-sm border border-dashed border-line bg-surface/60 p-3 text-center", pbox.className)}>
          <span className="text-xs font-semibold text-muted">Ad space · {pbox.width}×{pbox.height}</span>
          <span className="text-[0.6875rem] text-faint">{ad.reason} (shown in development only)</span>
        </div>
      </aside>
    );
  }
  if (ad.provider === "adsense") {
    return <AdsenseUnit client={ad.client} slot={ad.slot} format={ad.format} variant={ad.variant ?? "display"} devices={ad.devices} className={className} />;
  }
  const box = AD_BOX[ad.key];
  return (
    <aside aria-label="Advertisement" className={cx("flex flex-col items-center gap-1.5", deviceClass(ad.devices), className)}>
      <AdLabel />
      <div className={cx("relative overflow-hidden rounded-sm border border-line bg-surface", box.className)}>
        <SafeLink href={ad.href} rel={["sponsored"]} policy={{ allowFragment: false }} className="absolute inset-0 block" invalid={null}>
          <Image src={ad.imageUrl} alt={ad.alt} fill sizes={`${box.width}px`} className="object-cover" />
        </SafeLink>
      </div>
    </aside>
  );
}
