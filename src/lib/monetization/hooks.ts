"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AdAnalyticsEvent, AdGameMessage, AdHostMessageType, BreakOutcome, H5GameEligibility } from "@/types/monetization";
import { useMonetization } from "@/components/monetization/monetization-provider";
import { h5Api } from "./adsense";
import { createH5Controller, type H5Controller } from "./h5-games-ads";
import { initAdsPayload } from "./sdk-messages";

export interface RewardPromptState {
  label: string;
  accept: () => void;
  decline: () => void;
}

export const NO_H5: H5GameEligibility = { interstitial: false, rewarded: [], reason: "Not eligible." };

/**
 * Game-player side of H5 Games Ads. The game (sandboxed, cross-origin) asks
 * through the SDK; this hook decides, calls Google's adBreak on the host page
 * and answers the game. Pure logic lives in createH5Controller.
 */
export function useH5GameAds(opts: {
  eligibility: H5GameEligibility;
  /** Posts a host message to the current game frame. */
  send: (type: AdHostMessageType, payload: { id: string; outcome?: BreakOutcome }) => void;
  muted: boolean;
  onEvent: (name: AdAnalyticsEvent, props: Record<string, string | number | boolean>) => void;
  /** A reward was granted (the player marks the run as continued). */
  onRewardGranted?: () => void;
  /** Called when the host must leave fullscreen (Google's ads render on the page, not inside our element). */
  beforeAd?: () => void;
}) {
  const m = useMonetization();
  const allowed = !!m?.h5Allowed && (opts.eligibility.interstitial || opts.eligibility.rewarded.length > 0);
  const [prompt, setPrompt] = useState<RewardPromptState | null>(null);
  const [adActive, setAdActive] = useState(false);
  const ctlRef = useRef<H5Controller | null>(null);
  const sessionStart = useRef<number>(0);
  const configured = useRef(false);
  const latest = useRef(opts);
  useEffect(() => {
    latest.current = opts;
  });

  useEffect(() => {
    sessionStart.current = Date.now();
    return () => {
      ctlRef.current?.dispose();
      ctlRef.current = null;
    };
  }, []);

  // Preload the script (and ads) once the player mounts for an eligible game.
  useEffect(() => {
    if (!allowed || !m) return;
    let cancelled = false;
    void m.ensureLoaded().then((r) => {
      if (cancelled || r !== "loaded" || configured.current) return;
      const api = h5Api();
      if (!api) return;
      configured.current = true;
      api.adConfig({ preloadAdBreaks: "on", sound: latest.current.muted ? "off" : "on" });
    });
    return () => {
      cancelled = true;
    };
  }, [allowed, m]);

  // Keep Google informed about the game's sound state.
  useEffect(() => {
    if (configured.current) h5Api()?.adConfig({ sound: opts.muted ? "off" : "on" });
  }, [opts.muted]);

  const controller = useCallback((): H5Controller | null => {
    if (!m) return null;
    if (!ctlRef.current) {
      const api = h5Api();
      ctlRef.current = createH5Controller({
        adBreak: m.status === "ready" && api ? api.adBreak : null,
        caps: m.config.frequency,
        sessionStartedAt: sessionStart.current,
        onEvent: (n, p) => latest.current.onEvent(n, p),
        context: () => ({ visible: document.visibilityState === "visible", focused: document.hasFocus() }),
      });
    }
    return ctlRef.current;
  }, [m]);

  /** Handle one validated ad message from the game. Never throws; always answers. */
  const handle = useCallback(
    (msg: AdGameMessage) => {
      const { send, eligibility } = latest.current;
      const hooks = {
        pauseGame: () => {
          latest.current.beforeAd?.();
          setAdActive(true);
          send("ad_pause", { id: msg.id });
        },
        resumeGame: () => {
          setAdActive(false);
          send("ad_resume", { id: msg.id });
        },
      };
      const ctl = allowed && m?.status === "ready" ? controller() : null;
      if (msg.type === "ad_break_request") {
        if (!ctl || !eligibility.interstitial) {
          send("ad_break_done", { id: msg.id, outcome: "skipped" });
          return;
        }
        void ctl.requestInterstitial({ id: msg.id, name: msg.name, hooks }).then((r) => send("ad_break_done", { id: msg.id, outcome: r.outcome }));
        return;
      }
      const declared = eligibility.rewarded.find((r) => r.name === msg.name);
      if (!ctl || !declared) {
        send("reward_unavailable", { id: msg.id });
        return;
      }
      send("reward_prompt", { id: msg.id });
      void ctl
        .requestReward({
          id: msg.id,
          name: msg.name,
          // The prompt shows the server-validated manifest label, never text sent by the game.
          label: declared.label,
          hooks,
          prompt: { show: (p) => setPrompt(p), hide: () => setPrompt(null) },
        })
        .then((r) => {
          setPrompt(null);
          if (r.outcome === "granted") latest.current.onRewardGranted?.();
          send(r.outcome === "granted" ? "reward_granted" : r.outcome === "dismissed" ? "reward_dismissed" : "reward_unavailable", { id: msg.id });
        });
    },
    [allowed, m, controller],
  );

  return {
    /** `ads` block for the init message, or undefined when nothing is enabled (SDK then never asks). */
    initAds: allowed ? initAdsPayload(opts.eligibility) : undefined,
    handle,
    prompt,
    adActive,
  };
}
