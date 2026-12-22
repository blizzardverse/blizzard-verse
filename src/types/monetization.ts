/**
 * Monetization types (client-safe). Google AdSense website placements and the
 * Google H5 Games Ad Placement API (adBreak / adConfig), wired around the
 * platform's sandboxed game iframes.
 *
 * Nothing here is a Google API we invented: the adBreak/adConfig shapes mirror
 * https://developers.google.com/ad-placement/apis/adbreak and /adconfig.
 */

/** Rollout state, set per environment. Nothing is shown before `enabled`. */
export type AdsMode = "disabled" | "awaiting_approval" | "enabled";

/** The seven placements from the monetization spec. */
export const PLACEMENT_IDS = [
  "homeBetweenSections",
  "catalogBetweenRows",
  "gameInfoMultiplex",
  "gameInterstitial",
  "gameRewarded",
  "autoAnchor",
  "autoVignette",
] as const;
export type PlacementId = (typeof PLACEMENT_IDS)[number];

/** How each placement is delivered. */
export type PlacementKind = "display" | "multiplex" | "h5_interstitial" | "h5_rewarded" | "auto_ads";

export interface PlacementDefinition {
  id: PlacementId;
  label: string;
  kind: PlacementKind;
  /** Env var holding the AdSense ad unit (slot) id; null for H5 and Auto ads (no ad unit). */
  slotEnv: string | null;
  /** Where the toggle lives: our CMS/env, or the AdSense dashboard (Auto ads). */
  controlledIn: "site" | "adsense_dashboard";
  description: string;
}

/** Resolved, validated, client-safe configuration. Never contains secrets (publisher ids are public). */
export interface MonetizationConfig {
  adsMode: AdsMode;
  h5Mode: AdsMode;
  /** Validated `ca-pub-…` id, or null when missing/invalid (then nothing loads). */
  publisherId: string | null;
  /** Env slot ids per display placement (admin CMS may override per legacy slot). */
  slots: { home: string | null; catalog: string | null; multiplex: string | null; sidebar: string | null };
  /** `data-adbreak-test="on"`: only outside production (hard failure in production, see monetizationEnvIssues). */
  h5TestMode: boolean;
  /** `data-ad-frequency-hint`, e.g. "120s" (Google default 120s, max rate once every 30s). */
  h5FrequencyHint: string;
  /** Auto ads: load the page-level script on pages without units so dashboard-configured formats (anchor, vignette) can run. */
  autoAds: boolean;
  /** "site": our banner's ads choice; "google_cmp": Google Privacy & messaging CMP (required for EEA/UK/CH). */
  consentSource: "site" | "google_cmp";
  frequency: FrequencyCaps;
  isProduction: boolean;
}

/** Our own caps on top of Google's (Google's are authoritative; ours only ever reduce interruptions). */
export interface FrequencyCaps {
  /** No interstitial in the first N seconds of a game session. */
  initialGraceSeconds: number;
  /** Minimum seconds between two interstitials in the same session. */
  minSecondsBetweenInterstitials: number;
  /** Max interstitials per game session. */
  maxInterstitialsPerSession: number;
  /** Max rewarded ads offered per game session. */
  maxRewardsPerSession: number;
  /** Host gives up waiting for Google if no callback arrives (ms). */
  breakTimeoutMs: number;
  /** Max time an ad may hold the game paused before we resume anyway (ms). */
  maxAdDurationMs: number;
  /** Player has this long to answer our reward prompt (ms). */
  rewardPromptTimeoutMs: number;
}

/* ------------------------- Google Ad Placement API ------------------------ */

/** placementInfo.breakStatus, verbatim from Google's docs. */
export const BREAK_STATUSES = ["notReady", "timeout", "invalid", "error", "noAdPreloaded", "frequencyCapped", "ignored", "other", "dismissed", "viewed"] as const;
export type BreakStatus = (typeof BREAK_STATUSES)[number];

export interface PlacementInfo {
  breakType?: string;
  breakName?: string;
  breakFormat?: string;
  breakStatus?: BreakStatus | string;
}

export type AdBreakType = "preroll" | "start" | "pause" | "next" | "browse" | "reward";

/** The only valid adBreak() arguments (Google). */
export interface AdBreakParams {
  type: AdBreakType;
  name: string;
  beforeAd?: () => void;
  afterAd?: () => void;
  beforeReward?: (showAdFn: () => void) => void;
  adDismissed?: () => void;
  adViewed?: () => void;
  adBreakDone?: (placementInfo: PlacementInfo) => void;
}

export interface AdConfigParams {
  preloadAdBreaks?: "on" | "auto";
  sound?: "on" | "off";
  onReady?: () => void;
}

export type AdBreakFn = (params: AdBreakParams) => void;
export type AdConfigFn = (params: AdConfigParams) => void;

/* ------------------------- Game SDK v2 ad messages ------------------------ */

/** Declared by the game in manifest.json → `ads`, validated server-side. */
export interface GameAdsManifest {
  interstitial: boolean;
  rewarded: { name: string; label: string }[];
}

/** Effective per-game H5 eligibility sent to the player (manifest ∧ admin flag ∧ env mode ∧ source type). */
export interface H5GameEligibility {
  interstitial: boolean;
  rewarded: { name: string; label: string }[];
  /** Why H5 is off for this game (admin/debug display only). */
  reason: string | null;
}

/** game → host */
export type AdGameMessage =
  | { type: "ad_break_request"; id: string; breakType: "next"; name: string }
  | { type: "ad_reward_request"; id: string; name: string; label: string };

/** host → game */
export type AdHostMessageType =
  | "ad_pause"
  | "ad_resume"
  | "ad_break_done"
  | "reward_prompt"
  | "reward_granted"
  | "reward_unavailable"
  | "reward_dismissed";

/** Outcome of one interstitial request as reported to the game. */
export type BreakOutcome = "shown" | "skipped" | "unavailable" | "timeout";

/** Why the host skipped an interstitial without calling Google (our caps). */
export type SkipReason = "disabled" | "not_eligible" | "grace_period" | "too_soon" | "session_cap" | "busy" | "hidden" | "unavailable";

export type RewardOutcome = "granted" | "dismissed" | "unavailable";

/** Engagement events (first-party analytics). AdSense reports are the revenue source of truth. */
export const AD_ANALYTICS_EVENTS = [
  "ad_requested",
  "ad_completed",
  "ad_unavailable",
  "ad_reward_prompt",
  "ad_reward_accepted",
  "ad_reward_completed",
  "ad_reward_dismissed",
] as const;
export type AdAnalyticsEvent = (typeof AD_ANALYTICS_EVENTS)[number];
