"use client";
import { useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui/cx";
import { pushAdUnit } from "@/lib/monetization/adsense";
import { useMonetization } from "./monetization-provider";

export type AdUnitVariant = "display" | "multiplex";

const COLLAPSE_AFTER_MS = 15_000;

function useIsMobile(): boolean | null {
  const [mobile, setMobile] = useState<boolean | null>(null);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const update = () => setMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return mobile;
}

/**
 * One AdSense unit (`<ins class="adsbygoogle">`) with:
 * - nothing rendered on the server, when ads are off, without consent, on a
 *   disabled device, or when the script is blocked (no blank containers);
 * - a reserved min-height ONLY while loading (no layout jump when it fills);
 * - collapse when Google reports `data-ad-status="unfilled"` or nothing arrives;
 * - one push per `<ins>` even under React Strict Mode (DOM-node guard);
 * - a clear "Advertisement" / "Sponsored" label, never styled like a game card or button.
 */
export function AdUnit({
  client,
  slot,
  variant = "display",
  format = "auto",
  devices,
  className,
  minHeight,
}: {
  client: string;
  slot: string;
  variant?: AdUnitVariant;
  format?: "auto" | "rectangle" | "horizontal";
  devices?: { desktop: boolean; mobile: boolean };
  className?: string;
  minHeight?: number;
}) {
  const ctx = useMonetization();
  const mobile = useIsMobile();
  const insRef = useRef<HTMLModElement>(null);
  const [state, setState] = useState<"loading" | "filled" | "collapsed">("loading");
  const deviceOk = mobile !== null && (devices ? (mobile ? devices.mobile : devices.desktop) : true);
  const allowed = !!ctx?.displayAllowed && deviceOk && ctx.config.publisherId === client;

  useEffect(() => {
    if (!allowed || !ctx) return;
    const ins = insRef.current;
    if (!ins) return;
    let cancelled = false;
    const observer = new MutationObserver(() => {
      const s = ins.getAttribute("data-ad-status");
      if (s === "unfilled") setState("collapsed");
      else if (s === "filled") setState("filled");
    });
    observer.observe(ins, { attributes: true, attributeFilter: ["data-ad-status"] });
    const timer = window.setTimeout(() => {
      if (!ins.getAttribute("data-ad-status")) setState("collapsed");
    }, COLLAPSE_AFTER_MS);
    void ctx.ensureLoaded().then((r) => {
      if (cancelled) return;
      if (r !== "loaded") {
        setState("collapsed"); // blocked (ad blocker / network): hide, the page keeps working
        return;
      }
      if (ins.dataset.bvPushed === "1") return; // Strict Mode re-run on the same node
      ins.dataset.bvPushed = "1";
      if (!pushAdUnit()) setState("collapsed");
    });
    return () => {
      cancelled = true;
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [allowed, ctx]);

  if (!allowed || state === "collapsed") return null;
  const label = variant === "multiplex" ? "Sponsored" : "Advertisement";
  const reserve = minHeight ?? (variant === "multiplex" ? 280 : mobile ? 100 : 90);
  return (
    <aside aria-label={label} className={cx("flex w-full flex-col items-center gap-1.5", className)} data-ad-placement={variant}>
      <span className="self-start text-[0.6875rem] font-medium uppercase tracking-wide text-faint">{label}</span>
      <div className="w-full overflow-hidden" style={state === "loading" ? { minHeight: reserve } : undefined}>
        <ins
          ref={insRef}
          className="adsbygoogle block w-full"
          style={{ display: "block" }}
          data-ad-client={client}
          data-ad-slot={slot}
          data-ad-format={variant === "multiplex" ? "autorelaxed" : format}
          {...(variant === "display" && format === "auto" ? { "data-full-width-responsive": "true" } : {})}
        />
      </div>
    </aside>
  );
}
