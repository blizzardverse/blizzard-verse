/**
 * TEST-ONLY host fixture: wires the real monetization modules (config parser,
 * consent decision, AdSense loader singleton, H5 controller, SDK message
 * validation) to a real sandboxed game, like game-player.tsx does.
 * Never imported by application code.
 */
import { parseMonetizationEnv } from "@/config/monetization";
import { adsLoadDecision, type AdsConsentState } from "@/lib/monetization/consent";
import { h5Api, loadAdSense } from "@/lib/monetization/adsense";
import { createH5Controller } from "@/lib/monetization/h5-games-ads";
import { initAdsPayload, parseAdGameMessage } from "@/lib/monetization/sdk-messages";

interface FixtureWindow {
  __fixture: { status: string; events: string[]; sent: { type: string; payload: Record<string, unknown> }[]; gameovers: Record<string, unknown>[] };
}

const q = new URLSearchParams(location.search);
const slug = q.get("game") ?? "frostline-defense";
const { config } = parseMonetizationEnv(
  {
    NEXT_PUBLIC_ADSENSE_PUBLISHER_ID: q.get("pub") ?? "",
    NEXT_PUBLIC_ADS_MODE: q.get("ads") ?? "disabled",
    NEXT_PUBLIC_H5_GAMES_ADS: q.get("h5") ?? "disabled",
    NEXT_PUBLIC_H5_ADS_TEST: "on",
  },
  "test",
);
const consentParam = q.get("consent");
const consent: AdsConsentState = consentParam === "personalized" || consentParam === "non_personalized" ? { value: consentParam, at: Date.now() } : null;
const decision = adsLoadDecision({ consentMode: "opt-in", consent, source: "site" });
const eligibility = { interstitial: q.get("interstitial") === "1", rewarded: q.get("reward") ? [{ name: q.get("reward") ?? "", label: "Get an extra life" }] : [] };

const fx: FixtureWindow["__fixture"] = { status: "init", events: [], sent: [], gameovers: [] };
(window as unknown as FixtureWindow).__fixture = fx;

const frame = document.getElementById("frame") as HTMLIFrameElement;
const promptEl = document.getElementById("prompt") as HTMLDivElement;
function send(type: string, payload: Record<string, unknown>) {
  fx.sent.push({ type, payload });
  frame.contentWindow?.postMessage({ bv: 1, type, payload }, "*");
}

const h5On = config.h5Mode === "enabled" && !!config.publisherId && decision.load;
const ready: Promise<boolean> = h5On
  ? loadAdSense({ publisherId: config.publisherId ?? "", nonce: undefined, decision, h5: { frequencyHint: config.h5FrequencyHint, testMode: config.h5TestMode } }).then((r) => {
      fx.status = r;
      return r === "loaded";
    })
  : Promise.resolve(((fx.status = "off"), false));

const controller = ready.then((ok) => {
  const api = ok ? h5Api() : null;
  if (api) api.adConfig({ preloadAdBreaks: "on", sound: "on" });
  return createH5Controller({
    adBreak: api ? api.adBreak : null,
    // Fixture: no grace period so a test can reach a transition quickly (production uses DEFAULT_FREQUENCY).
    caps: { ...config.frequency, initialGraceSeconds: 0, minSecondsBetweenInterstitials: 0 },
    sessionStartedAt: Date.now(),
    onEvent: (n) => fx.events.push(n),
    context: () => ({ visible: true, focused: true }),
  });
});

window.addEventListener("message", (e) => {
  if (e.source !== frame.contentWindow || e.origin !== "null") return;
  const raw = e.data as { bv?: number; type?: string; payload?: Record<string, unknown> };
  if (!raw || raw.bv !== 1) return;
  if (raw.type === "ready") {
    void ready.then((ok) => send("init", ok ? { muted: false, saved: null, ads: initAdsPayload(eligibility) } : { muted: false, saved: null }));
    return;
  }
  if (raw.type === "gameover") fx.gameovers.push(raw.payload ?? {});
  const msg = parseAdGameMessage(e.data);
  if (!msg) return;
  void controller.then((ctl) => {
    const hooks = { pauseGame: () => send("ad_pause", { id: msg.id }), resumeGame: () => send("ad_resume", { id: msg.id }) };
    if (msg.type === "ad_break_request") {
      void ctl.requestInterstitial({ id: msg.id, name: msg.name, hooks }).then((r) => send("ad_break_done", { id: msg.id, outcome: r.outcome }));
      return;
    }
    send("reward_prompt", { id: msg.id });
    void ctl
      .requestReward({
        id: msg.id,
        name: msg.name,
        label: "Get an extra life",
        hooks,
        prompt: {
          show: (p) => {
            (document.getElementById("prompt-label") as HTMLElement).textContent = p.label;
            (document.getElementById("watch") as HTMLButtonElement).onclick = p.accept;
            (document.getElementById("nothanks") as HTMLButtonElement).onclick = p.decline;
            promptEl.classList.add("show");
          },
          hide: () => promptEl.classList.remove("show"),
        },
      })
      .then((r) => send(r.outcome === "granted" ? "reward_granted" : r.outcome === "dismissed" ? "reward_dismissed" : "reward_unavailable", { id: msg.id }));
  });
});

frame.src = `../../../games/${slug}/index.html`;
