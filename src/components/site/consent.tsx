"use client";
import Link from "next/link";
import { useMonetization } from "@/components/monetization/monetization-provider";
import { discardQueue } from "@/lib/client/analytics";
import { useConsent, useHydrated, useStore } from "@/lib/client/hooks";
import { consentStore } from "@/lib/client/storage";
import { adsConsentStore, setAdsConsent } from "@/lib/monetization/consent";

export function setConsent(value: "granted" | "denied"): void {
  consentStore.set({ value, at: Date.now() });
  if (value === "denied") discardQueue();
}

/**
 * Asks only what applies: about ads when ads can run here, about play statistics when the server
 * collects them. Both answers are one tap and can be changed on My shelf.
 */
export function Consent({ stats }: { stats: boolean }) {
  const consent = useConsent(), ads = useStore(adsConsentStore), ready = useHydrated(), m = useMonetization();
  const askAds = !!m && m.status !== "off" && m.config.consentSource === "site" && ads === null;
  const askStats = stats && consent === null;
  if (!ready || (!askAds && !askStats)) return null;
  const answer = (yes: boolean) => {
    if (askAds) setAdsConsent(yes ? "personalized" : "non_personalized");
    if (askStats) setConsent(yes ? "granted" : "denied");
  };
  return (
    <section className="consent" aria-label="Privacy choices" data-consent-purpose={askAds ? "ads" : "stats"}>
      <p>
        {askAds ? "Ads keep every game here free. Google may use cookies to pick ads that suit you, or show you general ones instead." : "We count plays and searches to see which games people like. Nothing is shared with other sites."}{" "}
        {askAds && askStats ? "We also count plays to see which games people like. " : null}
        <Link href="/privacy-policy" className="link">Privacy policy</Link>
      </p>
      <div>
        <button type="button" className="btn small snow" onClick={() => answer(false)}>{askAds ? "General ads only" : "No thanks"}</button>
        <button type="button" className="btn small" onClick={() => answer(true)}>{askAds ? "Allow ads that suit me" : "That’s fine"}</button>
      </div>
    </section>
  );
}
