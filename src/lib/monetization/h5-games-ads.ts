/**
 * Host-side controller for the Google H5 Games Ad Placement API.
 *
 * Games never talk to Google: they ask the host (SDK v2 postMessage) and
 * this controller calls the documented `adBreak()` on the host page.
 *
 * Guarantees (unit-tested in h5-games-ads.test.ts):
 * - one break at a time (concurrent requests are skipped, never queued);
 * - beforeAd → pause + mute the game, afterAd / adBreakDone → resume (once);
 * - adBreakDone is handled for EVERY breakStatus, including no-fill, and a
 *   timeout settles the request if Google never calls back (no deadlock);
 * - rewards: our confirmation prompt is shown only from beforeReward;
 *   showAdFn() is called only after the player accepts; the reward is
 *   granted only after adViewed, exactly once per request id; adDismissed,
 *   a declined prompt and every non-viewed breakStatus grant nothing.
 */
import type { AdAnalyticsEvent, AdBreakFn, BreakOutcome, FrequencyCaps, PlacementInfo, RewardOutcome, SkipReason } from "@/types/monetization";
import { createSessionPolicy, type PolicyContext, type SessionPolicy } from "./policy";

export interface H5Clock {
  now(): number;
  setTimeout(cb: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface H5ControllerOptions {
  /** Google's adBreak (null when the script is unavailable: every request resolves unavailable). */
  adBreak: AdBreakFn | null;
  caps: FrequencyCaps;
  sessionStartedAt: number;
  clock?: H5Clock;
  /** Engagement analytics (never revenue). */
  onEvent?: (name: AdAnalyticsEvent, props: Record<string, string | number | boolean>) => void;
  context: () => Omit<PolicyContext, "busy">;
}

export interface GameHooks {
  /** Pause and mute the game (synchronous; Google waits for beforeAd to return). */
  pauseGame(): void;
  /** Resume and restore audio. */
  resumeGame(): void;
}

export interface InterstitialResult {
  outcome: BreakOutcome;
  skipReason?: SkipReason;
  breakStatus?: string;
}

export interface RewardPromptApi {
  /** Show OUR confirmation UI. Call accept() / decline() from the player's choice. */
  show(p: { label: string; accept: () => void; decline: () => void }): void;
  hide(): void;
}

export interface RewardResult {
  outcome: RewardOutcome;
  skipReason?: SkipReason;
  breakStatus?: string;
}

const defaultClock: H5Clock = {
  now: () => Date.now(),
  setTimeout: (cb, ms) => setTimeout(cb, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface H5Controller {
  requestInterstitial(req: { id: string; name: string; hooks: GameHooks }): Promise<InterstitialResult>;
  requestReward(req: { id: string; name: string; label: string; hooks: GameHooks; prompt: RewardPromptApi }): Promise<RewardResult>;
  readonly busy: boolean;
  readonly policy: SessionPolicy;
  /** Settle anything in flight (unmount): resumes the game, grants nothing. */
  dispose(): void;
}

export function createH5Controller(opts: H5ControllerOptions): H5Controller {
  const clock = opts.clock ?? defaultClock;
  const policy = createSessionPolicy(opts.caps, opts.sessionStartedAt);
  const ev = (name: AdAnalyticsEvent, props: Record<string, string | number | boolean>) => {
    try {
      opts.onEvent?.(name, props);
    } catch {
      /* analytics must never break gameplay */
    }
  };
  let active: { cancel: () => void } | null = null;
  const settledIds = new Set<string>();

  function ctx(): PolicyContext {
    return { ...opts.context(), busy: active !== null };
  }

  function requestInterstitial(req: { id: string; name: string; hooks: GameHooks }): Promise<InterstitialResult> {
    if (settledIds.has(req.id)) return Promise.resolve({ outcome: "skipped", skipReason: "busy" });
    const skip = policy.checkInterstitial(clock.now(), ctx());
    if (skip) return Promise.resolve({ outcome: "skipped", skipReason: skip });
    const adBreak = opts.adBreak;
    if (!adBreak) return Promise.resolve({ outcome: "unavailable", skipReason: "unavailable" });

    return new Promise<InterstitialResult>((resolve) => {
      let paused = false;
      let done = false;
      let timer: unknown = null;
      const resumeOnce = () => {
        if (!paused) return;
        paused = false;
        req.hooks.resumeGame();
      };
      const settle = (r: InterstitialResult) => {
        if (done) return;
        done = true;
        if (timer !== null) clock.clearTimeout(timer);
        resumeOnce();
        active = null;
        settledIds.add(req.id);
        if (r.outcome === "shown") ev("ad_completed", { placement: "interstitial", name: req.name });
        else ev("ad_unavailable", { placement: "interstitial", name: req.name, status: r.breakStatus ?? r.outcome });
        resolve(r);
      };
      const arm = (ms: number) => {
        if (timer !== null) clock.clearTimeout(timer);
        timer = clock.setTimeout(() => settle({ outcome: "timeout", breakStatus: "host_timeout" }), ms);
      };
      active = { cancel: () => settle({ outcome: "timeout", breakStatus: "disposed" }) };
      ev("ad_requested", { placement: "interstitial", name: req.name });
      arm(opts.caps.breakTimeoutMs);
      try {
        adBreak({
          type: "next",
          name: req.name,
          beforeAd: () => {
            if (done || paused) return;
            paused = true;
            policy.recordInterstitial(clock.now());
            req.hooks.pauseGame();
            arm(opts.caps.maxAdDurationMs);
          },
          afterAd: () => resumeOnce(),
          adBreakDone: (info: PlacementInfo) => {
            const status = String(info?.breakStatus ?? "other");
            settle({ outcome: status === "viewed" || status === "dismissed" ? "shown" : "unavailable", breakStatus: status });
          },
        });
      } catch {
        settle({ outcome: "unavailable", breakStatus: "error" });
      }
    });
  }

  function requestReward(req: { id: string; name: string; label: string; hooks: GameHooks; prompt: RewardPromptApi }): Promise<RewardResult> {
    if (settledIds.has(req.id)) return Promise.resolve({ outcome: "unavailable", skipReason: "busy" });
    const skip = policy.checkReward(clock.now(), ctx());
    if (skip) return Promise.resolve({ outcome: "unavailable", skipReason: skip });
    const adBreak = opts.adBreak;
    if (!adBreak) return Promise.resolve({ outcome: "unavailable", skipReason: "unavailable" });

    return new Promise<RewardResult>((resolve) => {
      let paused = false;
      let done = false;
      let viewed = false;
      let prompted = false;
      let promptVisible = false;
      let timer: unknown = null;
      const resumeOnce = () => {
        if (!paused) return;
        paused = false;
        req.hooks.resumeGame();
      };
      const hidePrompt = () => {
        if (!promptVisible) return;
        promptVisible = false;
        req.prompt.hide();
      };
      const settle = (r: RewardResult) => {
        if (done) return;
        done = true;
        if (timer !== null) clock.clearTimeout(timer);
        hidePrompt();
        resumeOnce();
        active = null;
        settledIds.add(req.id);
        if (r.outcome === "granted") ev("ad_reward_completed", { name: req.name });
        else if (r.outcome === "dismissed") ev("ad_reward_dismissed", { name: req.name, status: r.breakStatus ?? "dismissed" });
        else ev("ad_unavailable", { placement: "rewarded", name: req.name, status: r.breakStatus ?? r.skipReason ?? "unavailable" });
        resolve(r);
      };
      const arm = (ms: number, onTimeout: () => void) => {
        if (timer !== null) clock.clearTimeout(timer);
        timer = clock.setTimeout(onTimeout, ms);
      };
      active = { cancel: () => settle(viewed ? { outcome: "granted" } : { outcome: "unavailable", breakStatus: "disposed" }) };
      ev("ad_requested", { placement: "rewarded", name: req.name });
      arm(opts.caps.breakTimeoutMs, () => settle({ outcome: "unavailable", breakStatus: "host_timeout" }));
      try {
        adBreak({
          type: "reward",
          name: req.name,
          beforeAd: () => {
            if (done || paused) return;
            paused = true;
            req.hooks.pauseGame();
            arm(opts.caps.maxAdDurationMs, () => settle(viewed ? { outcome: "granted" } : { outcome: "unavailable", breakStatus: "host_timeout" }));
          },
          afterAd: () => resumeOnce(),
          beforeReward: (showAdFn: () => void) => {
            if (done || prompted) return;
            prompted = true;
            promptVisible = true;
            ev("ad_reward_prompt", { name: req.name });
            arm(opts.caps.rewardPromptTimeoutMs, () => settle({ outcome: "dismissed", breakStatus: "prompt_timeout" }));
            req.prompt.show({
              label: req.label,
              accept: () => {
                if (done || !promptVisible) return;
                hidePrompt();
                ev("ad_reward_accepted", { name: req.name });
                policy.recordReward(clock.now());
                arm(opts.caps.maxAdDurationMs, () => settle(viewed ? { outcome: "granted" } : { outcome: "unavailable", breakStatus: "host_timeout" }));
                try {
                  showAdFn();
                } catch {
                  settle({ outcome: "unavailable", breakStatus: "error" });
                }
              },
              decline: () => {
                if (done) return;
                settle({ outcome: "dismissed", breakStatus: "declined" });
              },
            });
          },
          adDismissed: () => {
            // Closed before completion: no reward. adBreakDone follows and settles.
          },
          adViewed: () => {
            viewed = true;
          },
          adBreakDone: (info: PlacementInfo) => {
            const status = String(info?.breakStatus ?? "other");
            if (viewed) settle({ outcome: "granted", breakStatus: status });
            else if (status === "dismissed") settle({ outcome: "dismissed", breakStatus: status });
            else settle({ outcome: "unavailable", breakStatus: status });
          },
        });
      } catch {
        settle({ outcome: "unavailable", breakStatus: "error" });
      }
    });
  }

  return {
    requestInterstitial,
    requestReward,
    get busy() {
      return active !== null;
    },
    policy,
    dispose() {
      active?.cancel();
    },
  };
}
