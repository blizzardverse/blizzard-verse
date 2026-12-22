"use client";
import Link from "next/link";
import { useConsent, useHydrated } from "@/lib/client/hooks";
import { consentStore } from "@/lib/client/storage";
import { discardQueue } from "@/lib/client/analytics";
import { Button } from "@/components/ui/button";
import { useStore } from "@/lib/client/hooks";
import { adsConsentStore, setAdsConsent } from "@/lib/monetization/consent";
import { useMonetization } from "@/components/monetization/monetization-provider";

export function setConsent(value: "granted" | "denied"): void {
  consentStore.set({ value, at: Date.now() });
  if (value === "denied") discardQueue();
}

/**
 * Privacy choice bar. "opt-in": nothing is measured until the visitor allows it.
 * "notice": first-party measurement runs unless the visitor turns it off.
 */
export function ConsentBanner({ mode }: { mode: "opt-in" | "notice" }) {
  const consent = useConsent();
  const hydrated = useHydrated();
  const adsConsent = useStore(adsConsentStore);
  const monetization = useMonetization();
  // Ads are a separate purpose, asked only when ads can actually run here and our banner
  // (not Google's certified CMP) is the consent source.
  const askAds = !!monetization && monetization.status !== "off" && monetization.config.consentSource === "site" && adsConsent === null;
  if (!hydrated || (consent && !askAds)) return null;

  return (
    <section
      aria-label="Privacy choices"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto flex max-w-3xl flex-col gap-4 rounded-md border border-line-strong bg-raised p-4 shadow-[var(--shadow-card)] pb-[calc(1rem+env(safe-area-inset-bottom))] sm:inset-x-6 sm:p-5"
    >
      {!consent ? (
        <div className="sm:flex sm:items-center sm:gap-6">
          <p className="text-sm leading-relaxed text-fg/90">
            {mode === "opt-in"
              ? "Can we measure plays and searches to improve the catalog? We use first-party analytics only, with no cross-site tracking."
              : "We measure plays and searches with first-party analytics to improve the catalog. No cross-site tracking."}{" "}
            <Link href="/privacy-policy" className="text-frost underline underline-offset-4">
              Privacy policy
            </Link>
          </p>
          <div className="mt-3 flex shrink-0 gap-2 sm:mt-0">
            {mode === "opt-in" ? (
              <>
                <Button size="sm" variant="quiet" onClick={() => setConsent("denied")}>
                  Decline
                </Button>
                <Button size="sm" variant="primary" onClick={() => setConsent("granted")}>
                  Allow analytics
                </Button>
              </>
            ) : (
              <>
                <Button size="sm" variant="quiet" onClick={() => setConsent("denied")}>
                  Turn off
                </Button>
                <Button size="sm" variant="primary" onClick={() => setConsent("granted")}>
                  Got it
                </Button>
              </>
            )}
          </div>
        </div>
      ) : null}
      {askAds ? (
        <div className="border-t border-line pt-4 sm:flex sm:items-center sm:gap-6 first:border-t-0 first:pt-0" data-consent-purpose="ads">
          <p className="text-sm leading-relaxed text-fg/90">
            Games here are free thanks to Google ads. Google may use cookies to personalize ads; you can choose non-personalized ads instead.{" "}
            <Link href="/privacy-policy" className="text-frost underline underline-offset-4">
              How ads work
            </Link>
          </p>
          <div className="mt-3 flex shrink-0 gap-2 sm:mt-0">
            <Button size="sm" variant="quiet" onClick={() => setAdsConsent("non_personalized")}>
              Non-personalized ads
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setAdsConsent("personalized")}>
              Personalized ads
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
