/**
 * Centralized, client-safe monetization configuration.
 *
 * Every value comes from NEXT_PUBLIC_* environment variables (inlined by
 * Next.js at build time, so each one is referenced literally below). With a
 * mode other than "enabled" no Google script is ever loaded. The admin CMS (ad placements + the
 * monetization settings document) can only narrow what env allows.
 *
 * Validation is pure (`parseMonetizationEnv`) so it is unit-tested and also
 * reused by src/config/env.ts to fail startup on invalid production config.
 */
import type { AdsMode, FrequencyCaps, MonetizationConfig, PlacementDefinition, PlacementId } from "@/types/monetization";

/**
 * The site's own AdSense account, the same one as in public/ads.txt. It is public by design (every
 * AdSense page shows it). NEXT_PUBLIC_ADSENSE_PUBLISHER_ID overrides it.
 */
export const OWN_PUBLISHER_ID = "ca-pub-9478458174614714";
export const PUBLISHER_ID_RE = /^ca-pub-\d{16}$/;
export const SLOT_ID_RE = /^\d{6,20}$/;
const FREQUENCY_HINT_RE = /^(\d{2,4})s$/;
const MODES: readonly AdsMode[] = ["disabled", "awaiting_approval", "enabled"];

export const PLACEMENTS: Record<PlacementId, PlacementDefinition> = {
  homeBetweenSections: {
    id: "homeBetweenSections",
    label: "Homepage — between sections",
    kind: "display",
    slotEnv: "NEXT_PUBLIC_ADSENSE_SLOT_HOME",
    controlledIn: "site",
    description: "Responsive display unit between homepage sections (homepage builder “Ad” sections, slots Home — top / Home — middle).",
  },
  catalogBetweenRows: {
    id: "catalogBetweenRows",
    label: "Game catalog — between rows",
    kind: "display",
    slotEnv: "NEXT_PUBLIC_ADSENSE_SLOT_CATALOG",
    controlledIn: "site",
    description: "Responsive display unit after the first rows of /games and /categories/[slug] (never after every card).",
  },
  gameInfoMultiplex: {
    id: "gameInfoMultiplex",
    label: "Game page — multiplex below game info",
    kind: "multiplex",
    slotEnv: "NEXT_PUBLIC_ADSENSE_SLOT_MULTIPLEX",
    controlledIn: "site",
    description: "Multiplex (native grid) unit below the game information and related games, labeled “Sponsored”.",
  },
  gameInterstitial: {
    id: "gameInterstitial",
    label: "H5 interstitial between levels",
    kind: "h5_interstitial",
    slotEnv: null,
    controlledIn: "site",
    description: "adBreak({type:'next'}) at genuine level/wave transitions, only for games that declare it and are approved by an admin.",
  },
  gameRewarded: {
    id: "gameRewarded",
    label: "H5 rewarded (extra life / continue)",
    kind: "h5_rewarded",
    slotEnv: null,
    controlledIn: "site",
    description: "adBreak({type:'reward'}) with our own confirmation prompt; the reward is granted only from adViewed.",
  },
  autoAnchor: {
    id: "autoAnchor",
    label: "Auto ads — anchor (mobile edge)",
    kind: "auto_ads",
    slotEnv: null,
    controlledIn: "adsense_dashboard",
    description: "Configured in AdSense → Ads → By site → Auto ads. Exclude /games/* there (page exclusions) or turn anchor off.",
  },
  autoVignette: {
    id: "autoVignette",
    label: "Auto ads — vignette (between page navigations)",
    kind: "auto_ads",
    slotEnv: null,
    controlledIn: "adsense_dashboard",
    description: "Configured in AdSense Auto ads; Google controls frequency. Never triggered manually by our code.",
  },
};

export const DEFAULT_FREQUENCY: FrequencyCaps = {
  initialGraceSeconds: 60,
  minSecondsBetweenInterstitials: 120,
  maxInterstitialsPerSession: 6,
  maxRewardsPerSession: 3,
  breakTimeoutMs: 8_000,
  maxAdDurationMs: 90_000,
  rewardPromptTimeoutMs: 30_000,
};

/** Raw env shape (subset of process.env). */
export type MonetizationEnv = Partial<Record<string, string | undefined>>;

export interface EnvIssue {
  key: string;
  message: string;
}

function mode(v: string | undefined): AdsMode | null {
  const s = (v ?? "").trim();
  if (s === "") return "disabled";
  return (MODES as readonly string[]).includes(s) ? (s as AdsMode) : null;
}

function slot(v: string | undefined): string | null {
  const s = (v ?? "").trim();
  return SLOT_ID_RE.test(s) ? s : null;
}

/**
 * Pure parser: returns a safe config (invalid values are dropped and fall
 * back to "disabled") plus the list of problems for env validation.
 */
export function parseMonetizationEnv(raw: MonetizationEnv, nodeEnv: string | undefined): { config: MonetizationConfig; issues: EnvIssue[] } {
  const issues: EnvIssue[] = [];
  const isProduction = nodeEnv === "production";

  const pubRaw = (raw.NEXT_PUBLIC_ADSENSE_PUBLISHER_ID ?? "").trim();
  const publisherId = PUBLISHER_ID_RE.test(pubRaw) ? pubRaw : null;
  if (pubRaw && !publisherId) issues.push({ key: "NEXT_PUBLIC_ADSENSE_PUBLISHER_ID", message: "must look like ca-pub-0000000000000000 (16 digits) — copy it from AdSense → Account → Settings" });

  let adsMode = mode(raw.NEXT_PUBLIC_ADS_MODE);
  if (adsMode === null) {
    issues.push({ key: "NEXT_PUBLIC_ADS_MODE", message: "must be disabled, awaiting_approval or enabled" });
    adsMode = "disabled";
  }
  let h5Mode = mode(raw.NEXT_PUBLIC_H5_GAMES_ADS);
  if (h5Mode === null) {
    issues.push({ key: "NEXT_PUBLIC_H5_GAMES_ADS", message: "must be disabled, awaiting_approval or enabled" });
    h5Mode = "disabled";
  }
  if (adsMode !== "disabled" && !publisherId) {
    issues.push({ key: "NEXT_PUBLIC_ADSENSE_PUBLISHER_ID", message: `is required when NEXT_PUBLIC_ADS_MODE=${adsMode}` });
    adsMode = "disabled";
  }
  if (h5Mode !== "disabled" && !publisherId) {
    issues.push({ key: "NEXT_PUBLIC_ADSENSE_PUBLISHER_ID", message: `is required when NEXT_PUBLIC_H5_GAMES_ADS=${h5Mode}` });
    h5Mode = "disabled";
  }

  const slotKeys = ["NEXT_PUBLIC_ADSENSE_SLOT_HOME", "NEXT_PUBLIC_ADSENSE_SLOT_CATALOG", "NEXT_PUBLIC_ADSENSE_SLOT_MULTIPLEX", "NEXT_PUBLIC_ADSENSE_SLOT_SIDEBAR"] as const;
  for (const k of slotKeys) {
    const v = (raw[k] ?? "").trim();
    if (v && !SLOT_ID_RE.test(v)) issues.push({ key: k, message: "must be the numeric ad unit id (data-ad-slot) from AdSense → Ads → By ad unit" });
  }

  const testRaw = (raw.NEXT_PUBLIC_H5_ADS_TEST ?? "").trim();
  if (testRaw && testRaw !== "on" && testRaw !== "off") issues.push({ key: "NEXT_PUBLIC_H5_ADS_TEST", message: "must be on or off" });
  const testRequested = testRaw === "on";
  if (testRequested && isProduction) {
    issues.push({ key: "NEXT_PUBLIC_H5_ADS_TEST", message: "H5 ad test mode (data-adbreak-test) must never be on in a production build" });
  }
  // Test mode: on by default outside production when H5 is configured; never in production.
  const h5TestMode = !isProduction && (testRequested || testRaw === "");

  const hintRaw = (raw.NEXT_PUBLIC_H5_AD_FREQUENCY_HINT ?? "").trim();
  let h5FrequencyHint = "120s";
  if (hintRaw) {
    const m = FREQUENCY_HINT_RE.exec(hintRaw);
    const secs = m ? Number(m[1]) : NaN;
    if (!m || secs < 30) issues.push({ key: "NEXT_PUBLIC_H5_AD_FREQUENCY_HINT", message: 'must be like "120s" and at least "30s" (Google shows at most one ad every 30s)' });
    else h5FrequencyHint = `${secs}s`;
  }

  const autoRaw = (raw.NEXT_PUBLIC_ADSENSE_AUTO_ADS ?? "").trim();
  if (autoRaw && autoRaw !== "on" && autoRaw !== "off") issues.push({ key: "NEXT_PUBLIC_ADSENSE_AUTO_ADS", message: "must be on or off" });

  const consentRaw = (raw.NEXT_PUBLIC_ADS_CONSENT_SOURCE ?? "").trim();
  if (consentRaw && consentRaw !== "site" && consentRaw !== "google_cmp") issues.push({ key: "NEXT_PUBLIC_ADS_CONSENT_SOURCE", message: "must be site or google_cmp" });

  return {
    config: {
      adsMode,
      h5Mode,
      publisherId,
      slots: {
        home: slot(raw.NEXT_PUBLIC_ADSENSE_SLOT_HOME),
        catalog: slot(raw.NEXT_PUBLIC_ADSENSE_SLOT_CATALOG),
        multiplex: slot(raw.NEXT_PUBLIC_ADSENSE_SLOT_MULTIPLEX),
        sidebar: slot(raw.NEXT_PUBLIC_ADSENSE_SLOT_SIDEBAR),
      },
      h5TestMode,
      h5FrequencyHint,
      autoAds: autoRaw === "on",
      consentSource: consentRaw === "google_cmp" ? "google_cmp" : "site",
      frequency: DEFAULT_FREQUENCY,
      isProduction,
    },
    issues,
  };
}

/**
 * Env validation hook for src/config/env.ts (Request M-2). CI runs of
 * `next start` (APP_ENV=test) may keep test mode on.
 */
export function monetizationEnvIssues(raw: MonetizationEnv, nodeEnv: string | undefined): EnvIssue[] {
  const appEnv = raw.APP_ENV;
  return parseMonetizationEnv({ ...raw, NEXT_PUBLIC_ADSENSE_PUBLISHER_ID: raw.NEXT_PUBLIC_ADSENSE_PUBLISHER_ID || OWN_PUBLISHER_ID }, appEnv === "test" ? "test" : nodeEnv).issues;
}

/** Literal reads so Next.js inlines them into client bundles. */
function readEnv(): MonetizationEnv {
  return {
    NEXT_PUBLIC_ADSENSE_PUBLISHER_ID: process.env.NEXT_PUBLIC_ADSENSE_PUBLISHER_ID || OWN_PUBLISHER_ID,
    NEXT_PUBLIC_ADS_MODE: process.env.NEXT_PUBLIC_ADS_MODE,
    NEXT_PUBLIC_H5_GAMES_ADS: process.env.NEXT_PUBLIC_H5_GAMES_ADS,
    NEXT_PUBLIC_H5_ADS_TEST: process.env.NEXT_PUBLIC_H5_ADS_TEST,
    NEXT_PUBLIC_H5_AD_FREQUENCY_HINT: process.env.NEXT_PUBLIC_H5_AD_FREQUENCY_HINT,
    NEXT_PUBLIC_ADSENSE_AUTO_ADS: process.env.NEXT_PUBLIC_ADSENSE_AUTO_ADS,
    NEXT_PUBLIC_ADS_CONSENT_SOURCE: process.env.NEXT_PUBLIC_ADS_CONSENT_SOURCE,
    NEXT_PUBLIC_ADSENSE_SLOT_HOME: process.env.NEXT_PUBLIC_ADSENSE_SLOT_HOME,
    NEXT_PUBLIC_ADSENSE_SLOT_CATALOG: process.env.NEXT_PUBLIC_ADSENSE_SLOT_CATALOG,
    NEXT_PUBLIC_ADSENSE_SLOT_MULTIPLEX: process.env.NEXT_PUBLIC_ADSENSE_SLOT_MULTIPLEX,
    NEXT_PUBLIC_ADSENSE_SLOT_SIDEBAR: process.env.NEXT_PUBLIC_ADSENSE_SLOT_SIDEBAR,
  };
}

let cached: MonetizationConfig | null = null;

/**
 * The resolved config. In production a forbidden combination (H5 test mode)
 * throws, so a misconfigured build fails instead of shipping test ads.
 */
export function monetizationConfig(): MonetizationConfig {
  if (cached) return cached;
  const nodeEnv = process.env.NODE_ENV;
  const { config, issues } = parseMonetizationEnv(readEnv(), nodeEnv);
  const fatal = issues.find((i) => i.key === "NEXT_PUBLIC_H5_ADS_TEST" && nodeEnv === "production" && process.env.APP_ENV !== "test");
  if (fatal) throw new Error(`Invalid monetization configuration: ${fatal.key} ${fatal.message}`);
  cached = config;
  return config;
}

/** Test hook. */
export function resetMonetizationConfigCache(): void {
  cached = null;
}

/** Whether Google hosts must be added to the CSP (Request M-1). */
export function adsCspHostsEnabled(raw: MonetizationEnv = readEnv(), nodeEnv: string | undefined = process.env.NODE_ENV): boolean {
  const { config } = parseMonetizationEnv(raw, nodeEnv);
  return config.adsMode === "enabled" || config.h5Mode === "enabled";
}

/** Env slot id for a display placement. */
export function envSlotFor(config: MonetizationConfig, placement: "homeBetweenSections" | "catalogBetweenRows" | "gameInfoMultiplex" | "sidebar"): string | null {
  switch (placement) {
    case "homeBetweenSections":
      return config.slots.home;
    case "catalogBetweenRows":
      return config.slots.catalog;
    case "gameInfoMultiplex":
      return config.slots.multiplex;
    case "sidebar":
      return config.slots.sidebar;
  }
}
