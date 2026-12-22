"use client";
import { useEffect, useRef, useState } from "react";
import type { ScoreResultDTO, ScoreSessionDTO } from "@/types/dto";
import type { PlayerProps } from "./types";
import { createBridgeGuard, expectedOriginFor, hostMessage, parseAspectRatio, targetOriginFor, type GameMessage, type HostMessageType } from "@/lib/client/bridge";
import { MemoryToken } from "@/lib/security/memory-token";
import { apiFetch, ApiClientError, rateLimitMessage } from "@/lib/client/api";
import { track } from "@/lib/client/analytics";
import { prefsStore, GRAPHICS_QUALITIES, type GraphicsQuality, nicknameStore, readGameSave, writeGameSave, recordAchievement, recordRecent, recordScore } from "@/lib/client/storage";
import { IconButton, Button, Spinner } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { cx } from "@/components/ui/cx";
import { useSiteConfig } from "../site-config";
import { AdBreak } from "./ad-break";
import { AdSlot } from "../ad-slot";
import { formatNumber } from "@/lib/format";
import { NO_H5, useH5GameAds } from "@/lib/monetization/hooks";
import { RewardPrompt } from "@/components/monetization/reward-prompt";

type Phase = "ad" | "loading" | "playing" | "error" | "timeout";
type Result = { score: number; submitting: boolean; outcome: ScoreResultDTO | null; error: string | null };

const LOAD_TIMEOUT_MS = 25_000;
const SANDBOX_PACKAGE = "allow-scripts allow-pointer-lock";
/** Single-use score-session token (one player per page): memory only, expires, cleared on pagehide/logout. */
const scoreToken = new MemoryToken({ label: "score-session", defaultTtlMs: 30 * 60_000 });

/**
 * Games heavy enough to benefit from a Low / Medium / High choice. Every other game (puzzles,
 * Orchard Slash) always runs at full quality and shows no selector.
 */
const GRAPHICS_SELECTABLE = new Set(["last-light", "ice-serpent", "glacier-dash", "drift-rally", "frostline-defense"]);

/**
 * Permissions delegated to the game frame: only these three, and only to the
 * frame's own origin ('src'). The top-level Permissions-Policy header must also
 * list GAME_ORIGIN for fullscreen/gamepad/autoplay (see docs/security/FRONTEND.md §10).
 */
export const FRAME_ALLOW = "fullscreen 'src'; gamepad 'src'; autoplay 'src'";

interface FullscreenDoc extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}
interface FullscreenEl extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

function fullscreenElement(): Element | null {
  const d = document as FullscreenDoc;
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
}

/** Sandbox per launch kind. Packages never get allow-same-origin. */
export function sandboxFor(kind: "package" | "embed" | "hosted", url: string, pageOrigin: string): string {
  if (kind === "package") return SANDBOX_PACKAGE;
  // Third-party embeds run on their own origin; allow-same-origin lets them use
  // their own storage. Never granted if the URL would share our origin.
  try {
    if (new URL(url).origin !== pageOrigin) return `${SANDBOX_PACKAGE} allow-same-origin`;
  } catch {
    /* invalid URL: keep the strict sandbox */
  }
  return SANDBOX_PACKAGE;
}

export default function GamePlayer({ game, preAd, postAd, leaderboardsEnabled, h5 }: PlayerProps) {
  const launch = game.launch;
  const { historyRetentionDays } = useSiteConfig();
  const toast = useToast();
  const wrapRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const sessionStart = useRef<number | null>(null);
  const [phase, setPhase] = useState<Phase>(preAd ? "ad" : "loading");
  const [attempt, setAttempt] = useState(0);
  const [caps, setCaps] = useState<{ restart: boolean; mute: boolean; save: boolean } | null>(null);
  const [muted, setMuted] = useState(() => prefsStore.get().sound === "off");
  const [graphics, setGraphics] = useState<GraphicsQuality>(() => prefsStore.get().graphics);
  const graphicsSelectable = GRAPHICS_SELECTABLE.has(game.slug);
  const [fullscreen, setFullscreen] = useState(false);
  const [liveScore, setLiveScore] = useState<number | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [orientationDismissed, setOrientationDismissed] = useState(false);
  const [orientationMismatch, setOrientationMismatch] = useState(false);
  const scoringOn = game.scoring.enabled && leaderboardsEnabled;
  const ratio = parseAspectRatio(game.aspectRatio);

  const sandbox = launch ? sandboxFor(launch.kind, launch.url, typeof window !== "undefined" ? window.location.origin : "") : SANDBOX_PACKAGE;
  const expectedOrigin = launch ? expectedOriginFor(launch.url, sandbox) : null;
  // Exact origin for embeds; "*" only for opaque-origin sandboxed frames (no origin string can address them).
  const targetOrigin = launch ? targetOriginFor(launch.url, sandbox) : null;

  function send(type: HostMessageType, payload: Record<string, unknown> = {}) {
    if (!targetOrigin) return;
    // eslint-disable-next-line bv-frontend/no-wildcard-postmessage -- targetOrigin is "*" only for opaque sandboxed package frames; messages carry no secrets
    frameRef.current?.contentWindow?.postMessage(hostMessage(type, payload), targetOrigin);
  }

  // H5 Games Ads (host side): games ask via SDK v2, Google's adBreak runs on this page.
  const rewardUsedRef = useRef(false);
  const ads = useH5GameAds({
    eligibility: h5 ?? NO_H5,
    send: (type, payload) => send(type, payload),
    muted,
    onEvent: (name, props) => track(name, { gameSlug: game.slug, props }),
    onRewardGranted: () => {
      rewardUsedRef.current = true;
    },
    beforeAd: () => {
      // Google renders ads on the page; leave our fullscreen element so the ad is visible.
      if (fullscreenElement()) {
        const d = document as FullscreenDoc;
        void Promise.resolve(d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.()).catch(() => undefined);
      }
    },
  });

  function focusFrame() {
    frameRef.current?.focus();
  }

  async function requestScoreSession() {
    if (!scoringOn) return;
    scoreToken.clear();
    try {
      const s = await apiFetch<ScoreSessionDTO>(`/api/v1/games/${encodeURIComponent(game.slug)}/score-session`, { method: "POST", json: {} });
      scoreToken.set(s.token, s.expiresAt);
    } catch {
      scoreToken.clear(); // score submission is skipped; the game still plays
    }
  }

  async function submitScore(msg: Extract<GameMessage, { type: "gameover" }>) {
    // A rewarded continue was granted during this run: mark it, whatever the game reports.
    const continued = rewardUsedRef.current || msg.stats.continued === 1;
    rewardUsedRef.current = false;
    const token = scoreToken.take();
    setResult({ score: msg.score, submitting: !!token, outcome: null, error: null });
    if (!token) return;
    const nickname = nicknameStore.get() || undefined;
    try {
      const outcome = await apiFetch<ScoreResultDTO>(`/api/v1/games/${encodeURIComponent(game.slug)}/scores`, {
        method: "POST",
        json: { token, score: msg.score, durationMs: msg.durationMs, stats: continued ? { ...msg.stats, continued: 1 } : msg.stats, ...(msg.replay ? { replay: msg.replay } : {}), ...(nickname ? { nickname } : {}) },
      });
      setResult({ score: msg.score, submitting: false, outcome, error: null });
      recordScore({ slug: game.slug, gameTitle: game.title, score: msg.score, status: outcome.status, verified: outcome.verified, at: Date.now() }, historyRetentionDays);
      track("score_submitted", { gameSlug: game.slug, props: { status: outcome.status, verified: outcome.verified } });
    } catch (err) {
      const message = err instanceof ApiClientError ? (err.isRateLimited ? rateLimitMessage(err) : err.message) : "Your score couldn't be submitted.";
      setResult({ score: msg.score, submitting: false, outcome: null, error: message });
    } finally {
      void requestScoreSession(); // fresh single-use token for the next run
    }
  }

  async function onAchievement(id: string) {
    const def = game.achievements.find((a) => a.id === id);
    if (!def) return;
    const isNew = recordAchievement({ gameId: game.id, slug: game.slug, gameTitle: game.title, id: def.id, name: def.name, at: Date.now() }, historyRetentionDays);
    if (!isNew) return;
    toast({ tone: "achievement", title: `Achievement unlocked: ${def.name}`, description: def.description });
    try {
      await apiFetch(`/api/v1/games/${encodeURIComponent(game.slug)}/achievements`, { method: "POST", json: { id: def.id } });
    } catch {
      /* stored locally; server record is best-effort */
    }
  }

  // Message bridge: only the current iframe's window may talk to us, and every payload is validated.
  const handlerRef = useRef<(msg: GameMessage) => void>(() => {});
  useEffect(() => {
    handlerRef.current = (msg: GameMessage) => {
      switch (msg.type) {
        case "ready":
          setCaps(msg.caps);
          setPhase("playing");
          send("init", { muted, quality: graphicsSelectable ? graphics : "high", saved: msg.caps.save ? readGameSave(game.id) : null, ...(ads.initAds ? { ads: ads.initAds } : {}) });
          break;
        case "score":
          setLiveScore(msg.score);
          break;
        case "gameover":
          void submitScore(msg);
          break;
        case "save":
          if (!writeGameSave(game.id, msg.data)) toast({ tone: "error", title: "Progress not saved", description: "The save data was too large or not allowed." });
          break;
        case "achievement":
          void onAchievement(msg.id);
          break;
        case "event":
          break;
        case "ad_break_request":
        case "ad_reward_request":
          ads.handle(msg);
          break;
      }
    };
  });

  // Source + origin + rate guard; a new guard per frame attempt, disposed on unmount/reload.
  useEffect(() => {
    const guard = createBridgeGuard({ getSource: () => frameRef.current?.contentWindow ?? null, expectedOrigin });
    function onMessage(e: MessageEvent) {
      const msg = guard.accept({ source: e.source, origin: e.origin, data: e.data });
      if (msg) handlerRef.current(msg);
    }
    window.addEventListener("message", onMessage);
    return () => {
      guard.dispose();
      window.removeEventListener("message", onMessage);
    };
  }, [expectedOrigin, attempt]);

  useEffect(() => () => scoreToken.clear(), []);

  // Session lifecycle: starts when the frame is mounted (after any ad), ends on unmount/pagehide.
  const frameMounted = phase !== "ad" && !!launch;
  useEffect(() => {
    if (!frameMounted) return;
    const startedAt = Date.now();
    sessionStart.current = startedAt;
    let ended = false;
    track("game_session_start", { gameSlug: game.slug, categorySlug: game.categorySlug ?? undefined });
    recordRecent({ id: game.id, slug: game.slug }, historyRetentionDays);
    void requestScoreSession();
    const end = () => {
      if (ended) return;
      ended = true;
      track("game_session_end", { gameSlug: game.slug, props: { durationMs: Date.now() - startedAt } });
    };
    window.addEventListener("pagehide", end);
    return () => {
      window.removeEventListener("pagehide", end);
      end();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one session per mounted frame
  }, [frameMounted, game.id]);

  // Load timeout per attempt.
  useEffect(() => {
    if (phase !== "loading") return;
    const t = setTimeout(() => setPhase("timeout"), LOAD_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [phase, attempt]);

  // Fullscreen state sync.
  useEffect(() => {
    const onChange = () => {
      const active = fullscreenElement() === wrapRef.current;
      setFullscreen(active);
      if (active) focusFrame();
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, []);

  // Orientation hint on touch devices when the game requires one orientation.
  useEffect(() => {
    if (game.orientation === "any") return;
    const coarse = window.matchMedia("(pointer: coarse)");
    const portrait = window.matchMedia("(orientation: portrait)");
    const update = () => setOrientationMismatch(coarse.matches && (game.orientation === "portrait") !== portrait.matches);
    update();
    portrait.addEventListener("change", update);
    return () => portrait.removeEventListener("change", update);
  }, [game.orientation]);

  async function toggleFullscreen() {
    const el = wrapRef.current as FullscreenEl | null;
    if (!el) return;
    const d = document as FullscreenDoc;
    try {
      if (fullscreenElement()) {
        await (d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.());
      } else {
        await (el.requestFullscreen ? el.requestFullscreen({ navigationUI: "hide" }) : el.webkitRequestFullscreen?.());
        track("game_fullscreen", { gameSlug: game.slug });
      }
    } catch {
      toast({ tone: "info", title: "Fullscreen isn't available in this browser." });
    }
  }

  function changeGraphics(next: GraphicsQuality) {
    setGraphics(next);
    prefsStore.set({ ...prefsStore.get(), graphics: next });
    send("quality", { quality: next });
    focusFrame();
  }

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    send("mute", { muted: next });
    focusFrame();
  }

  function restart() {
    setResult(null);
    setLiveScore(null);
    send("restart");
    focusFrame();
  }

  function reload() {
    setCaps(null);
    setResult(null);
    setLiveScore(null);
    setPhase("loading");
    setAttempt((a) => a + 1);
  }

  function playAgain() {
    if (caps?.restart) restart();
    else reload();
  }

  if (!launch) {
    return (
      <div className="grid aspect-video place-items-center rounded-lg border border-line bg-surface p-6 text-center text-sm text-muted">
        This game isn&apos;t available to play right now.
      </div>
    );
  }

  return (
    <div
      ref={wrapRef}
      // select-none: dragging or double-clicking near the frame must not select (and tint) the game.
      className={cx("flex select-none flex-col overflow-hidden rounded-lg border border-line bg-ink", fullscreen && "h-full w-full rounded-none border-0")}
    >
      <div className={cx("relative mx-auto w-full", fullscreen && "flex min-h-0 flex-1 items-center justify-center")}>
        <div
          className="relative mx-auto bg-sunken"
          style={
            fullscreen
              ? { aspectRatio: `${ratio.w} / ${ratio.h}`, width: `min(100vw, calc((100dvh - 3.5rem) * ${ratio.w} / ${ratio.h}))` }
              : { aspectRatio: `${ratio.w} / ${ratio.h}`, width: `min(100%, calc(78dvh * ${ratio.w} / ${ratio.h}))` }
          }
        >
          {phase === "ad" && preAd ? (
            <AdBreak ad={preAd} onDone={() => setPhase("loading")} />
          ) : (
            <iframe
              key={attempt}
              ref={frameRef}
              // eslint-disable-next-line bv-frontend/no-unsafe-href -- launch.url is server-built (package on GAME_ORIGIN) or validated by assertAllowedEmbedUrl; the frame is sandboxed
              src={launch.url}
              title={`${game.title} game`}
              sandbox={sandbox}
              allow={FRAME_ALLOW}
              referrerPolicy="no-referrer"
              loading="eager"
              className="absolute inset-0 size-full border-0"
              onLoad={() => {
                focusFrame();
                // Games that don't use the SDK never send "ready"; consider them playable once loaded.
                setTimeout(() => setPhase((p) => (p === "loading" ? "playing" : p)), launch.kind === "package" ? 4000 : 300);
              }}
              onError={() => setPhase("error")}
            />
          )}

          {phase === "loading" ? (
            <div className="pointer-events-none absolute inset-0 grid place-items-center bg-ink/90" role="status">
              <span className="flex items-center gap-3 text-sm text-muted">
                <Spinner className="text-frost" />
                Loading {game.title}
              </span>
            </div>
          ) : null}

          {phase === "error" || phase === "timeout" ? (
            <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-ink/95 p-6 text-center">
              <Icon name="alert" size={28} className="text-danger" />
              <p className="max-w-sm text-sm text-fg">
                {phase === "timeout" ? "The game is taking too long to load. Check your connection and try again." : "The game failed to load."}
              </p>
              <Button variant="secondary" icon="restart" onClick={reload}>
                Try again
              </Button>
            </div>
          ) : null}

          {orientationMismatch && !orientationDismissed && phase !== "ad" ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-ink/95 p-6 text-center">
              <Icon name="rotate" size={32} className="text-frost" />
              <p className="max-w-xs text-sm text-fg">Rotate your device to {game.orientation} for the best experience.</p>
              <Button size="sm" variant="quiet" onClick={() => { setOrientationDismissed(true); focusFrame(); }}>
                Play anyway
              </Button>
            </div>
          ) : null}

          {ads.prompt ? <RewardPrompt prompt={ads.prompt} /> : null}

          {result ? (
            <ResultPanel
              result={result}
              scoringOn={scoringOn}
              postAd={postAd}
              lowerIsBetter={game.scoring.lowerIsBetter}
              onPlayAgain={playAgain}
              onClose={() => {
                setResult(null);
                focusFrame();
              }}
            />
          ) : null}
        </div>
      </div>

      <div className="flex h-14 items-center gap-1 border-t border-line bg-surface px-2 sm:px-3">
        <p className="min-w-0 flex-1 truncate px-1 text-sm">
          <span className="font-semibold text-fg">{game.title}</span>
          {liveScore !== null ? <span className="ml-3 tabular-nums text-muted">Score {formatNumber(liveScore)}</span> : null}
        </p>
        {graphicsSelectable ? (
        <label className="mr-1 flex items-center gap-1.5 text-xs text-muted">
          <span className="hidden sm:inline">Graphics</span>
          <select
            aria-label="Graphics quality"
            value={graphics}
            onChange={(e) => changeGraphics(e.target.value as GraphicsQuality)}
            className="h-8 rounded-md border border-line bg-sunken px-2 text-xs text-fg outline-none focus-visible:ring-2 focus-visible:ring-frost"
          >
            {GRAPHICS_QUALITIES.map((q) => (
              <option key={q} value={q}>
                {q === "low" ? "Low" : q === "medium" ? "Medium" : "High"}
              </option>
            ))}
          </select>
        </label>
        ) : null}
        {caps?.restart ? <IconButton icon="restart" label="Restart game" size="sm" onClick={restart} /> : null}
        {caps?.mute ? <IconButton icon={muted ? "mute" : "volume"} label={muted ? "Unmute" : "Mute"} pressed={muted} size="sm" onClick={toggleMute} /> : null}
        <IconButton icon={fullscreen ? "exit-fullscreen" : "fullscreen"} label={fullscreen ? "Exit fullscreen" : "Fullscreen"} size="sm" onClick={toggleFullscreen} />
      </div>
    </div>
  );
}

function ResultPanel({
  result,
  scoringOn,
  postAd,
  lowerIsBetter,
  onPlayAgain,
  onClose,
}: {
  result: Result;
  scoringOn: boolean;
  postAd: PlayerProps["postAd"];
  lowerIsBetter: boolean;
  onPlayAgain: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const o = result.outcome;
  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="false"
      aria-labelledby="result-title"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
      className="absolute inset-0 flex items-center justify-center overflow-y-auto bg-ink/90 p-4 outline-none"
    >
      <div className="flex w-full max-w-md flex-col items-center gap-5 text-center">
        <div>
          <p className="text-sm text-muted">{lowerIsBetter ? "Your result" : "Final score"}</p>
          <h3 id="result-title" className="mt-1 font-display text-5xl font-bold tabular-nums tracking-[-0.04em] text-fg">
            {formatNumber(result.score)}
          </h3>
        </div>
        {scoringOn ? (
          <div className="min-h-12 text-sm" aria-live="polite">
            {result.submitting ? (
              <span className="inline-flex items-center gap-2 text-muted">
                <Spinner /> Submitting score
              </span>
            ) : o ? (
              <div className="flex flex-col items-center gap-1.5">
                <span className={cx("inline-flex items-center gap-1.5 font-medium", o.status === "accepted" ? (o.verified ? "text-success" : "text-fg") : o.status === "flagged" ? "text-warning" : "text-danger")}>
                  <Icon name={o.verified ? "shield-check" : o.status === "accepted" ? "check" : "alert"} size={16} />
                  {o.status === "accepted" ? (o.verified ? "Verified score" : "Score recorded (unverified)") : o.status === "flagged" ? "Score flagged for review" : "Score not accepted"}
                  {o.rank ? <span className="text-muted">, rank #{o.rank}</span> : null}
                </span>
                {o.message ? <span className="max-w-xs text-muted">{o.message}</span> : null}
              </div>
            ) : result.error ? (
              <span className="text-danger">{result.error}</span>
            ) : (
              <span className="text-muted">Scores aren&apos;t submitted for this run.</span>
            )}
          </div>
        ) : null}
        <div className="flex gap-2">
          <Button variant="primary" icon="restart" onClick={onPlayAgain}>
            Play again
          </Button>
          <Button variant="quiet" onClick={onClose}>
            Close
          </Button>
        </div>
        {postAd ? <AdSlot ad={postAd} className="mt-2 w-full" /> : null}
      </div>
    </div>
  );
}
