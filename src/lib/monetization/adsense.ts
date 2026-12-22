/**
 * Google AdSense loader: ONE script for the whole site (display units, Auto
 * ads and the H5 Ad Placement API all use adsbygoogle.js).
 *
 * - Module-level singleton promise: React Strict Mode double effects,
 *   multiple ad units and client-side navigations all share one load.
 * - Browser-only: callers run it from effects; nothing touches `window`
 *   during SSR (the functions take an injectable environment for tests).
 * - The script carries the per-request CSP nonce ('strict-dynamic' then
 *   trusts what it loads) and Google's documented attributes:
 *   `?client=` + `data-ad-client`, and for H5 games `data-ad-frequency-hint`
 *   and — outside production only — `data-adbreak-test="on"`.
 * - The H5 bootstrap is Google's documented snippet
 *   `window.adsbygoogle = window.adsbygoogle || []; var adBreak = adConfig = function(o) {adsbygoogle.push(o);}`
 *   written as code (no inline script, so no CSP exception is needed).
 * - Blocked / failed loads resolve to "blocked" (never reject): callers
 *   collapse their containers and the site keeps working.
 */
import type { AdBreakFn, AdBreakParams, AdConfigFn, AdConfigParams } from "@/types/monetization";
import type { AdsLoadDecision } from "./consent";

export const ADSENSE_SRC = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js";
export const SCRIPT_ID = "bv-adsbygoogle";
const LOAD_TIMEOUT_MS = 15_000;

/** adsbygoogle queue as documented by Google (array + flags). */
export interface AdsByGoogleQueue {
  push(item: object): unknown;
  requestNonPersonalizedAds?: number;
  pauseAdRequests?: number;
}

export interface AdsWindow {
  adsbygoogle?: AdsByGoogleQueue;
  adBreak?: AdBreakFn;
  adConfig?: AdConfigFn;
}

export interface ScriptLike {
  id: string;
  src: string;
  async: boolean;
  crossOrigin: string | null;
  nonce?: string;
  setAttribute(name: string, value: string): void;
  addEventListener(type: "load" | "error", cb: () => void): void;
}

export interface LoaderEnv {
  win: AdsWindow;
  getScript(id: string): ScriptLike | null;
  createScript(): ScriptLike;
  append(s: ScriptLike): void;
  setTimeout(cb: () => void, ms: number): unknown;
}

export type LoadResult = "loaded" | "blocked";

export interface LoadOptions {
  publisherId: string;
  nonce: string | undefined;
  decision: AdsLoadDecision;
  /** Present when the H5 Games Ad Placement API is active for this site. */
  h5?: { frequencyHint: string; testMode: boolean } | null;
}

let pending: Promise<LoadResult> | null = null;
let state: "idle" | "loading" | LoadResult = "idle";

function browserEnv(): LoaderEnv | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  return {
    win: window as unknown as AdsWindow,
    getScript: (id) => document.getElementById(id) as unknown as ScriptLike | null,
    createScript: () => document.createElement("script") as unknown as ScriptLike,
    append: (s) => void document.head.appendChild(s as unknown as Node),
    setTimeout: (cb, ms) => window.setTimeout(cb, ms),
  };
}

/** Google's documented queue + H5 bootstrap. Idempotent. */
export function ensureQueue(win: AdsWindow): AdsByGoogleQueue {
  const q: AdsByGoogleQueue = win.adsbygoogle ?? [];
  win.adsbygoogle = q;
  if (!win.adBreak || !win.adConfig) {
    const fn = (o: AdBreakParams | AdConfigParams) => {
      (win.adsbygoogle ?? q).push(o);
    };
    win.adBreak = fn;
    win.adConfig = fn;
  }
  return q;
}

/** Apply consent flags (can be called again when the visitor changes their choice). */
export function applyConsentFlags(win: AdsWindow, decision: AdsLoadDecision): void {
  const q = ensureQueue(win);
  q.requestNonPersonalizedAds = decision.nonPersonalized ? 1 : 0;
  q.pauseAdRequests = decision.pauseRequests ? 1 : 0;
}

/** Load adsbygoogle.js once. Never rejects. */
export function loadAdSense(opts: LoadOptions, env: LoaderEnv | null = browserEnv()): Promise<LoadResult> {
  if (!env) return Promise.resolve("blocked");
  if (!opts.decision.load) return Promise.resolve("blocked");
  applyConsentFlags(env.win, opts.decision);
  if (pending) return pending;

  pending = new Promise<LoadResult>((resolve) => {
    let done = false;
    const finish = (r: LoadResult) => {
      if (done) return;
      done = true;
      state = r;
      resolve(r);
    };
    const existing = env.getScript(SCRIPT_ID);
    if (existing) {
      // Inserted by an earlier module instance (HMR) — assume it ran.
      finish("loaded");
      return;
    }
    state = "loading";
    const s = env.createScript();
    s.id = SCRIPT_ID;
    s.async = true;
    s.crossOrigin = "anonymous";
    if (opts.nonce) s.nonce = opts.nonce;
    s.src = `${ADSENSE_SRC}?client=${encodeURIComponent(opts.publisherId)}`;
    s.setAttribute("data-ad-client", opts.publisherId);
    if (opts.h5) {
      s.setAttribute("data-ad-frequency-hint", opts.h5.frequencyHint);
      if (opts.h5.testMode) s.setAttribute("data-adbreak-test", "on");
    }
    s.addEventListener("load", () => finish("loaded"));
    s.addEventListener("error", () => finish("blocked"));
    env.setTimeout(() => finish("blocked"), LOAD_TIMEOUT_MS);
    env.append(s);
  });
  return pending;
}

export function adSenseState(): "idle" | "loading" | LoadResult {
  return state;
}

/** Request one `<ins class="adsbygoogle">` fill. Returns false if the queue is unavailable. */
export function pushAdUnit(env: LoaderEnv | null = browserEnv()): boolean {
  if (!env) return false;
  try {
    ensureQueue(env.win).push({});
    return true;
  } catch {
    return false;
  }
}

/** The documented adBreak/adConfig functions (after ensureQueue). */
export function h5Api(env: LoaderEnv | null = browserEnv()): { adBreak: AdBreakFn; adConfig: AdConfigFn } | null {
  if (!env) return null;
  ensureQueue(env.win);
  const { adBreak, adConfig } = env.win;
  return adBreak && adConfig ? { adBreak, adConfig } : null;
}

/** Test hook. */
export function __resetAdSenseForTests(): void {
  pending = null;
  state = "idle";
}
