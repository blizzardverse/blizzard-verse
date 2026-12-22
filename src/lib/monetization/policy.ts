/**
 * Our own frequency caps for H5 ads, per game session. They only ever
 * REDUCE interruptions; Google's own caps (data-ad-frequency-hint, default
 * 120s, and its internal rules) still apply on top.
 */
import type { FrequencyCaps, SkipReason } from "@/types/monetization";

export interface PolicyContext {
  /** document.visibilityState === "visible" */
  visible: boolean;
  /** The page (or the game frame inside it) has focus. */
  focused: boolean;
  /** Another break / reward is currently active. */
  busy: boolean;
}

export interface SessionPolicy {
  checkInterstitial(now: number, ctx: PolicyContext): SkipReason | null;
  recordInterstitial(now: number): void;
  checkReward(now: number, ctx: PolicyContext): SkipReason | null;
  recordReward(now: number): void;
  readonly interstitials: number;
  readonly rewards: number;
}

export function createSessionPolicy(caps: FrequencyCaps, sessionStartedAt: number): SessionPolicy {
  let interstitials = 0;
  let rewards = 0;
  let lastInterstitialAt: number | null = null;

  function common(ctx: PolicyContext): SkipReason | null {
    if (ctx.busy) return "busy";
    if (!ctx.visible || !ctx.focused) return "hidden";
    return null;
  }

  return {
    checkInterstitial(now, ctx) {
      const c = common(ctx);
      if (c) return c;
      if (now - sessionStartedAt < caps.initialGraceSeconds * 1000) return "grace_period";
      if (interstitials >= caps.maxInterstitialsPerSession) return "session_cap";
      if (lastInterstitialAt !== null && now - lastInterstitialAt < caps.minSecondsBetweenInterstitials * 1000) return "too_soon";
      return null;
    },
    recordInterstitial(now) {
      interstitials++;
      lastInterstitialAt = now;
    },
    checkReward(_now, ctx) {
      const c = common(ctx);
      if (c) return c;
      if (rewards >= caps.maxRewardsPerSession) return "session_cap";
      return null;
    },
    recordReward() {
      rewards++;
    },
    get interstitials() {
      return interstitials;
    },
    get rewards() {
      return rewards;
    },
  };
}
