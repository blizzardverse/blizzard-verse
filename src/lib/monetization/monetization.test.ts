import { afterEach, describe, expect, it } from "vitest";
import { monetizationEnvIssues, parseMonetizationEnv } from "@/config/monetization";
import { __resetAdSenseForTests, applyConsentFlags, ensureQueue, loadAdSense, pushAdUnit, type AdsWindow, type LoaderEnv, type ScriptLike } from "./adsense";
import { adsLoadDecision, parseAdsConsent } from "./consent";
import { initAdsPayload, parseAdGameMessage } from "./sdk-messages";

const PUB = "ca-pub-1234567890123456";

describe("monetization env config", () => {
  it("defaults to everything disabled with no issues", () => {
    const { config, issues } = parseMonetizationEnv({}, "production");
    expect(issues).toEqual([]);
    expect(config).toMatchObject({ adsMode: "disabled", h5Mode: "disabled", publisherId: null, h5TestMode: false, autoAds: false, consentSource: "site" });
  });

  it("validates publisher id, modes and slots and never invents values", () => {
    const { config, issues } = parseMonetizationEnv(
      { NEXT_PUBLIC_ADSENSE_PUBLISHER_ID: "pub-123", NEXT_PUBLIC_ADS_MODE: "enabled", NEXT_PUBLIC_H5_GAMES_ADS: "maybe", NEXT_PUBLIC_ADSENSE_SLOT_HOME: "abc" },
      "development",
    );
    expect(config.publisherId).toBeNull();
    expect(config.adsMode).toBe("disabled"); // enabled without a valid publisher id is refused
    expect(config.h5Mode).toBe("disabled");
    expect(config.slots.home).toBeNull();
    expect(issues.map((i) => i.key).sort()).toEqual(["NEXT_PUBLIC_ADSENSE_PUBLISHER_ID", "NEXT_PUBLIC_ADSENSE_PUBLISHER_ID", "NEXT_PUBLIC_ADSENSE_SLOT_HOME", "NEXT_PUBLIC_H5_GAMES_ADS"]);
  });

  it("accepts a complete configuration", () => {
    const { config, issues } = parseMonetizationEnv(
      {
        NEXT_PUBLIC_ADSENSE_PUBLISHER_ID: PUB,
        NEXT_PUBLIC_ADS_MODE: "enabled",
        NEXT_PUBLIC_H5_GAMES_ADS: "awaiting_approval",
        NEXT_PUBLIC_ADSENSE_SLOT_CATALOG: "1234567890",
        NEXT_PUBLIC_H5_AD_FREQUENCY_HINT: "60s",
        NEXT_PUBLIC_ADSENSE_AUTO_ADS: "on",
        NEXT_PUBLIC_ADS_CONSENT_SOURCE: "google_cmp",
        NEXT_PUBLIC_H5_ADS_TEST: "off",
      },
      "production",
    );
    expect(issues).toEqual([]);
    expect(config).toMatchObject({ adsMode: "enabled", h5Mode: "awaiting_approval", publisherId: PUB, h5FrequencyHint: "60s", autoAds: true, consentSource: "google_cmp", h5TestMode: false });
    expect(config.slots.catalog).toBe("1234567890");
  });

  it("H5 test mode: on by default in dev, never in production (hard issue)", () => {
    expect(parseMonetizationEnv({}, "development").config.h5TestMode).toBe(true);
    expect(parseMonetizationEnv({ NEXT_PUBLIC_H5_ADS_TEST: "off" }, "development").config.h5TestMode).toBe(false);
    const prod = parseMonetizationEnv({ NEXT_PUBLIC_H5_ADS_TEST: "on" }, "production");
    expect(prod.config.h5TestMode).toBe(false);
    expect(prod.issues.some((i) => i.key === "NEXT_PUBLIC_H5_ADS_TEST")).toBe(true);
    // CI runs of `next start` (APP_ENV=test) are allowed to keep test mode
    expect(monetizationEnvIssues({ NEXT_PUBLIC_H5_ADS_TEST: "on", APP_ENV: "test" }, "production")).toEqual([]);
  });

  it("rejects frequency hints faster than Google's 30s minimum", () => {
    expect(parseMonetizationEnv({ NEXT_PUBLIC_H5_AD_FREQUENCY_HINT: "10s" }, "test").issues[0]?.key).toBe("NEXT_PUBLIC_H5_AD_FREQUENCY_HINT");
  });
});

describe("ads consent gating", () => {
  it("opt-in: nothing loads until the visitor chooses", () => {
    expect(adsLoadDecision({ consentMode: "opt-in", consent: null, source: "site" })).toMatchObject({ load: false });
    expect(adsLoadDecision({ consentMode: "opt-in", consent: { value: "non_personalized", at: 1 }, source: "site" })).toMatchObject({ load: true, nonPersonalized: true });
    expect(adsLoadDecision({ consentMode: "opt-in", consent: { value: "personalized", at: 1 }, source: "site" })).toMatchObject({ load: true, nonPersonalized: false });
  });
  it("notice: non-personalized until a choice; google_cmp pauses requests until a choice", () => {
    expect(adsLoadDecision({ consentMode: "notice", consent: null, source: "site" })).toMatchObject({ load: true, nonPersonalized: true });
    expect(adsLoadDecision({ consentMode: "opt-in", consent: null, source: "google_cmp" })).toMatchObject({ load: true, pauseRequests: true });
  });
  it("parses stored consent strictly", () => {
    expect(parseAdsConsent({ value: "personalized", at: 5 })).toEqual({ value: "personalized", at: 5 });
    expect(parseAdsConsent({ value: "granted", at: 5 })).toBeNull();
    expect(parseAdsConsent("x")).toBeNull();
  });
});

function fakeEnv() {
  const win: AdsWindow = {};
  const appended: (ScriptLike & { attrs: Record<string, string>; fire(t: "load" | "error"): void })[] = [];
  const timers: (() => void)[] = [];
  const env: LoaderEnv = {
    win,
    getScript: (id) => appended.find((s) => s.id === id) ?? null,
    createScript: () => {
      const ls: Record<string, (() => void)[]> = { load: [], error: [] };
      const attrs: Record<string, string> = {};
      const s = {
        id: "",
        src: "",
        async: false,
        crossOrigin: null as string | null,
        nonce: undefined as string | undefined,
        attrs,
        setAttribute(n: string, v: string) {
          this.attrs[n] = v;
        },
        addEventListener(t: "load" | "error", cb: () => void) {
          ls[t]?.push(cb);
        },
        fire(t: "load" | "error") {
          for (const cb of ls[t] ?? []) cb();
        },
      };
      return s;
    },
    append: (s) => void appended.push(s as (typeof appended)[number]),
    setTimeout: (cb) => void timers.push(cb),
  };
  return { env, win, appended, timers };
}

const allow = { load: true, nonPersonalized: false, pauseRequests: false, reason: null };

describe("AdSense loader", () => {
  afterEach(() => __resetAdSenseForTests());

  it("inserts exactly one script even when called repeatedly (Strict Mode / many units)", async () => {
    const f = fakeEnv();
    const p1 = loadAdSense({ publisherId: PUB, nonce: "n0nce", decision: allow, h5: { frequencyHint: "120s", testMode: true } }, f.env);
    const p2 = loadAdSense({ publisherId: PUB, nonce: "n0nce", decision: allow }, f.env);
    expect(p1).toBe(p2);
    expect(f.appended).toHaveLength(1);
    const s = f.appended[0];
    expect(s?.src).toBe(`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${PUB}`);
    expect(s?.nonce).toBe("n0nce");
    expect(s?.crossOrigin).toBe("anonymous");
    expect(s?.attrs).toEqual({ "data-ad-client": PUB, "data-ad-frequency-hint": "120s", "data-adbreak-test": "on" });
    s?.fire("load");
    expect(await p1).toBe("loaded");
    expect(f.appended).toHaveLength(1);
  });

  it("never adds data-adbreak-test when test mode is off", () => {
    const f = fakeEnv();
    void loadAdSense({ publisherId: PUB, nonce: undefined, decision: allow, h5: { frequencyHint: "120s", testMode: false } }, f.env);
    expect(f.appended[0]?.attrs["data-adbreak-test"]).toBeUndefined();
  });

  it("resolves blocked on error (ad blocker) or timeout, never rejects", async () => {
    const f = fakeEnv();
    const p = loadAdSense({ publisherId: PUB, nonce: undefined, decision: allow }, f.env);
    f.appended[0]?.fire("error");
    expect(await p).toBe("blocked");
    __resetAdSenseForTests();
    const g = fakeEnv();
    const q = loadAdSense({ publisherId: PUB, nonce: undefined, decision: allow }, g.env);
    g.timers[0]?.();
    expect(await q).toBe("blocked");
  });

  it("does not load without consent, nor during SSR", async () => {
    const f = fakeEnv();
    expect(await loadAdSense({ publisherId: PUB, nonce: undefined, decision: { ...allow, load: false } }, f.env)).toBe("blocked");
    expect(f.appended).toHaveLength(0);
    expect(await loadAdSense({ publisherId: PUB, nonce: undefined, decision: allow }, null)).toBe("blocked");
  });

  it("bootstraps adBreak/adConfig onto the adsbygoogle queue (Google's documented snippet) and sets consent flags", () => {
    const f = fakeEnv();
    const q = ensureQueue(f.win);
    f.win.adBreak?.({ type: "next", name: "wave-2" });
    f.win.adConfig?.({ preloadAdBreaks: "on" });
    expect(q).toEqual([{ type: "next", name: "wave-2" }, { preloadAdBreaks: "on" }]);
    applyConsentFlags(f.win, { load: true, nonPersonalized: true, pauseRequests: true, reason: null });
    expect(f.win.adsbygoogle?.requestNonPersonalizedAds).toBe(1);
    expect(f.win.adsbygoogle?.pauseAdRequests).toBe(1);
    applyConsentFlags(f.win, allow);
    expect(f.win.adsbygoogle?.pauseAdRequests).toBe(0);
    expect(pushAdUnit(f.env)).toBe(true);
  });
});

describe("SDK v2 ad message validation", () => {
  it("accepts well-formed requests only", () => {
    expect(parseAdGameMessage({ bv: 1, type: "ad_break_request", payload: { id: "a1-2", breakType: "next", name: "wave-2" } })).toEqual({ type: "ad_break_request", id: "a1-2", breakType: "next", name: "wave-2" });
    expect(parseAdGameMessage({ bv: 1, type: "ad_reward_request", payload: { id: "r1", name: "extra-life", label: " Extra\u0000 life " } })).toEqual({ type: "ad_reward_request", id: "r1", name: "extra-life", label: "Extra life" });
  });
  it.each([
    { bv: 2, type: "ad_break_request", payload: { id: "a", breakType: "next", name: "x" } },
    { bv: 1, type: "ad_break_request", payload: { id: "a", breakType: "start", name: "x" } }, // only "next"
    { bv: 1, type: "ad_break_request", payload: { id: "A B", breakType: "next", name: "x" } },
    { bv: 1, type: "ad_break_request", payload: { id: "a", breakType: "next", name: "<script>" } },
    { bv: 1, type: "ad_reward_request", payload: { id: "a".repeat(49), name: "x" } },
    { bv: 1, type: "ad_reward_request", payload: { id: "a", name: 5 } },
    { bv: 1, type: "reward_granted", payload: { id: "a" } }, // host-only type
    { bv: 1, type: "ad_break_request", payload: [] },
    null,
  ])("rejects %j", (m) => {
    expect(parseAdGameMessage(m)).toBeNull();
  });
  it("init payload exposes reward names only", () => {
    expect(initAdsPayload({ interstitial: true, rewarded: [{ name: "extra-life" }] })).toEqual({ interstitial: true, rewarded: ["extra-life"] });
  });
});

