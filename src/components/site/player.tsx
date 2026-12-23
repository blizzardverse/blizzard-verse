"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import type { PublicGame } from "@/server/content";
import type { ScoreResultDTO, ScoreSessionDTO } from "@/types/dto";
import type { H5GameEligibility } from "@/types/monetization";
import { track } from "@/lib/client/analytics";
import { ApiClientError, apiFetch, rateLimitMessage } from "@/lib/client/api";
import { createBridgeGuard, expectedOriginFor, hostMessage, targetOriginFor, type GameMessage, type HostMessageType } from "@/lib/client/bridge";
import { GRAPHICS_QUALITIES, nicknameStore, prefsStore, readGameSave, recordAchievement, recordRecent, recordScore, writeGameSave, type GraphicsQuality } from "@/lib/client/storage";
import { useStore } from "@/lib/client/hooks";
import { useH5GameAds } from "@/lib/monetization/hooks";
import { MemoryToken } from "@/lib/security/memory-token";
import { Ico } from "./icons";
import { useNotice } from "./notice";
import { RewardAsk } from "./reward-ask";
import { SaveButton } from "./save-button";
import { SCORED } from "./board";
import { World } from "./world";

export type PlayerGame = Pick<PublicGame, "slug" | "title" | "theme" | "lockup" | "art" | "cover" | "launch" | "capabilities" | "achievements" | "aspectRatio" | "category"> & { scored: boolean; lowerIsBetter: boolean };
type Phase = "poster" | "loading" | "playing" | "failed" | "no3d";

const LOAD_TIMEOUT_MS = 30_000;
/** Uploaded games run in an opaque sandbox: no access to this page, its cookies or its storage. */
const SANDBOX_PACKAGE = "allow-scripts allow-pointer-lock";
/** Handed only to the address in `src`, not to anything the frame navigates to. */
export const FRAME_ALLOW = "fullscreen 'src'; gamepad 'src'; autoplay 'src'";
const NAMES: Record<GraphicsQuality, string> = { auto: "Auto", low: "Low", medium: "Medium", high: "High" };
const scoreToken = new MemoryToken({ label: "score-session", defaultTtlMs: 30 * 60_000 });

interface FullDoc extends Document { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void }
interface FullEl extends HTMLElement { webkitRequestFullscreen?: () => Promise<void> | void }
const fullEl = () => document.fullscreenElement ?? (document as FullDoc).webkitFullscreenElement ?? null;
const leaveFull = () => { const d = document as FullDoc; return Promise.resolve(d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.()).catch(() => undefined); };

/** Third-party embeds keep their own origin; packages never do. Built-in games are our own code and need no sandbox. */
export function sandboxFor(kind: "built-in" | "package" | "embed" | "hosted", url: string, page: string): string | undefined {
  if (kind === "built-in") return undefined;
  if (kind === "package") return SANDBOX_PACKAGE;
  try { if (new URL(url).origin !== page) return `${SANDBOX_PACKAGE} allow-same-origin`; } catch { /* keep the strict sandbox */ }
  return SANDBOX_PACKAGE;
}

/** Built-in games draw with WebGL 2. Asking first gives a useful answer at once, not a time-out. */
function draws3D(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(gl);
  } catch { return false; }
}

const small = () => window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 760;
const origin = () => window.location.origin;

export function Player({ game, record, h5, keepDays }: { game: PlayerGame; record: boolean; h5: H5GameEligibility; keepDays: number }) {
  const say = useNotice();
  const prefs = useStore(prefsStore);
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [phase, setPhase] = useState<Phase>("poster");
  const [attempt, setAttempt] = useState(0);
  const [cover, setCover] = useState(false);
  const [full, setFull] = useState(false);
  const rewarded = useRef(false);
  const page = useSyncExternalStore(() => () => {}, origin, () => "");
  const launch = game.launch;
  const muted = prefs.sound === "off", quality = prefs.graphics;
  const sandbox = launch ? sandboxFor(launch.kind, launch.url, page) : SANDBOX_PACKAGE;
  const own = launch?.kind === "built-in";
  const expected = !launch ? null : own ? page : expectedOriginFor(launch.url, sandbox ?? "");
  const target = !launch ? null : own ? page : targetOriginFor(launch.url, sandbox ?? "");

  const send = useCallback((type: HostMessageType, payload: Record<string, unknown> = {}) => {
    if (!target) return;
    // eslint-disable-next-line bv-frontend/no-wildcard-postmessage -- "*" only for opaque sandboxed packages, which have no address; the messages carry no secrets
    frame.current?.contentWindow?.postMessage(hostMessage(type, payload), target);
  }, [target]);

  const ads = useH5GameAds({
    eligibility: h5,
    send: (type, payload) => send(type, payload),
    muted,
    onEvent: (name, props) => track(name, { gameSlug: game.slug, props }),
    onRewardGranted: () => { rewarded.current = true; },
    beforeAd: () => { if (fullEl()) void leaveFull(); }, // Google draws its ads on the page itself
  });

  const start = useCallback(() => {
    if (!launch) return;
    if (launch.kind === "built-in" && !draws3D()) { setPhase("no3d"); return; }
    setPhase("loading");
    recordRecent({ id: game.slug, slug: game.slug }, keepDays);
    if (small()) {
      setCover(true);
      if (window.location.hash !== "#play") window.history.pushState(window.history.state, "", "#play");
      const el = box.current as FullEl | null;
      void Promise.resolve(el?.requestFullscreen ? el.requestFullscreen({ navigationUI: "hide" }) : el?.webkitRequestFullscreen?.()).catch(() => undefined);
    }
  }, [launch, game.slug, keepDays]);

  const stop = useCallback(() => {
    setPhase("poster");
    setCover(false);
    if (fullEl()) void leaveFull();
    window.requestAnimationFrame(() => box.current?.scrollIntoView({ block: "nearest", behavior: "instant" })); // back where the game was opened
  }, []);

  // "/games/x#play" starts at once; the back button leaves the game before it leaves the page.
  useEffect(() => {
    const t = window.location.hash === "#play" ? window.setTimeout(start, 380) : 0;
    const pop = () => { if (window.location.hash !== "#play") stop(); };
    window.addEventListener("popstate", pop);
    return () => { window.clearTimeout(t); window.removeEventListener("popstate", pop); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page
  }, []);

  useEffect(() => {
    if (!cover) return;
    const d = document.documentElement;
    d.style.overflow = "hidden";
    return () => { d.style.overflow = ""; };
  }, [cover]);

  useEffect(() => {
    const on = () => { const mine = fullEl() === box.current; setFull(mine); if (mine) frame.current?.focus(); };
    document.addEventListener("fullscreenchange", on);
    document.addEventListener("webkitfullscreenchange", on);
    return () => { document.removeEventListener("fullscreenchange", on); document.removeEventListener("webkitfullscreenchange", on); };
  }, []);

  useEffect(() => {
    if (phase !== "loading") return;
    const t = window.setTimeout(() => setPhase("failed"), LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [phase, attempt]);

  const running = phase === "loading" || phase === "playing";
  useEffect(() => {
    if (!running) return;
    const at = Date.now();
    track("game_session_start", { gameSlug: game.slug, categorySlug: game.category });
    if (record && game.scored) void newSession(game.slug);
    let done = false;
    const end = () => { if (!done) { done = true; track("game_session_end", { gameSlug: game.slug, props: { durationMs: Date.now() - at } }); } };
    window.addEventListener("pagehide", end);
    return () => { window.removeEventListener("pagehide", end); end(); scoreToken.clear(); };
  }, [running, game.slug, game.category, game.scored, record]);

  async function submit(msg: Extract<GameMessage, { type: "gameover" }>) {
    const continued = rewarded.current || msg.stats.continued === 1;
    rewarded.current = false;
    const token = scoreToken.take();
    if (!record || !game.scored || !token) return;
    const nickname = nicknameStore.get() || undefined;
    try {
      const r = await apiFetch<ScoreResultDTO>(`/api/v1/games/${encodeURIComponent(game.slug)}/scores`, { method: "POST", json: { token, score: msg.score, durationMs: msg.durationMs, stats: continued ? { ...msg.stats, continued: 1 } : msg.stats, ...(msg.replay ? { replay: msg.replay } : {}), ...(nickname ? { nickname } : {}) } });
      recordScore({ slug: game.slug, gameTitle: game.title, score: msg.score, status: r.status, verified: r.verified, at: Date.now() }, keepDays);
      track("score_submitted", { gameSlug: game.slug, props: { status: r.status, verified: r.verified } });
      if (r.status === "accepted") window.dispatchEvent(new Event(SCORED));
      if (r.status === "accepted" && r.rank && r.rank <= 100) say({ icon: "cup", title: `You are number ${r.rank} on the board`, text: r.message || undefined });
    } catch (err) {
      if (err instanceof ApiClientError && err.isRateLimited) say({ tone: "bad", title: "Score not sent", text: rateLimitMessage(err) });
    } finally {
      void newSession(game.slug);
    }
  }

  function unlocked(id: string) {
    const a = game.achievements.find((x) => x.id === id);
    if (!a || !recordAchievement({ gameId: game.slug, slug: game.slug, gameTitle: game.title, id: a.id, name: a.name, at: Date.now() }, 0)) return;
    say({ icon: "cup", title: a.name, text: a.description });
    if (record) void apiFetch(`/api/v1/games/${encodeURIComponent(game.slug)}/achievements`, { method: "POST", json: { id } }).catch(() => undefined);
  }

  const handler = useRef<(m: GameMessage) => void>(() => {});
  useEffect(() => {
    handler.current = (m) => {
      switch (m.type) {
        case "ready":
          setPhase("playing");
          send("init", { muted, quality, autostart: true, saved: m.caps.save ? readGameSave(game.slug) : null, ...(ads.initAds ? { ads: ads.initAds } : {}) });
          frame.current?.focus();
          break;
        case "pref":
          prefsStore.set({ ...prefsStore.get(), ...(m.quality ? { graphics: m.quality } : {}), ...(m.muted !== undefined ? { sound: m.muted ? "off" : "on" } : {}) });
          break;
        case "gameover": void submit(m); break;
        case "save": writeGameSave(game.slug, m.data); break;
        case "achievement": unlocked(m.id); break;
        case "ad_break_request":
        case "ad_reward_request": ads.handle(m); break;
        default: break;
      }
    };
  });

  // Only the current frame may talk to the page, and every message is checked and rate-limited.
  useEffect(() => {
    if (!running) return;
    const guard = createBridgeGuard({ getSource: () => frame.current?.contentWindow ?? null, expectedOrigin: expected });
    const on = (e: MessageEvent) => { const m = guard.accept({ source: e.source, origin: e.origin, data: e.data }); if (m) handler.current(m); };
    window.addEventListener("message", on);
    return () => { guard.dispose(); window.removeEventListener("message", on); };
  }, [running, expected, attempt]);

  const setQuality = (q: GraphicsQuality) => { prefsStore.set({ ...prefsStore.get(), graphics: q }); send("quality", { quality: q }); frame.current?.focus(); };
  const setMuted = (m: boolean) => { prefsStore.set({ ...prefsStore.get(), sound: m ? "off" : "on" }); send("mute", { muted: m }); frame.current?.focus(); };
  const toggleFull = async () => {
    if (fullEl()) return void leaveFull();
    const el = box.current as FullEl | null;
    try { await (el?.requestFullscreen ? el.requestFullscreen({ navigationUI: "hide" }) : el?.webkitRequestFullscreen?.()); track("game_fullscreen", { gameSlug: game.slug }); } catch { setCover(true); }
  };

  const [rw, rh] = game.aspectRatio.split(":").map(Number);
  return (
    <div ref={box} className="player on-dark" data-cover={cover} data-full={full} data-phase={phase} style={{ "--ratio": own ? undefined : `${rw || 16} / ${rh || 9}` } as CSSProperties}>
      <div className="player-view" data-fixed={!own}>
        {running && launch && page ? (
          <iframe
            key={attempt}
            ref={frame}
            // eslint-disable-next-line bv-frontend/no-unsafe-href -- our own path for built-in games, or an address the server built or validated
            src={launch.url}
            title={game.title}
            sandbox={sandbox}
            allow={FRAME_ALLOW}
            referrerPolicy={own ? undefined : "no-referrer"}
            onLoad={() => { frame.current?.focus(); if (!own) window.setTimeout(() => setPhase((p) => (p === "loading" ? "playing" : p)), 4000); }}
          />
        ) : (
          <World game={game} first heading="h1" />
        )}
        {phase === "poster" ? (
          <div className="player-go">
            {launch ? <button type="button" className="btn big" onClick={start}><Ico name="play" /> Play<span className="vh"> {game.title}</span></button> : <p>This game can’t be played right now.</p>}
          </div>
        ) : null}
        {phase === "loading" ? <div className="player-wait" role="status"><span className="vh">Loading {game.title}</span></div> : null}
        {phase === "failed" ? (
          <div className="player-fail" role="alert">
            <p>{game.title} is taking too long to load. Check your connection, then try again.</p>
            <button type="button" className="btn" onClick={() => { setAttempt((a) => a + 1); setPhase("loading"); }}><Ico name="again" /> Try again</button>
          </div>
        ) : null}
        {phase === "no3d" ? (
          <div className="player-fail" role="alert">
            <p>{game.title} needs 3D graphics, and this browser has them switched off. Turn on graphics acceleration in the browser’s settings, or open this page in another browser.</p>
            <button type="button" className="btn" onClick={start}><Ico name="again" /> Try again</button>
          </div>
        ) : null}
        {ads.prompt ? <RewardAsk prompt={ads.prompt} /> : null}
      </div>
      <div className="player-bar">
        {cover ? <button type="button" className="icon" aria-label="Leave the game" onClick={() => { if (window.location.hash === "#play") window.history.back(); else stop(); }}><Ico name="back" /></button> : null}
        <b className="player-name">{game.title}</b>
        {own ? (
          <div className="grades" role="radiogroup" aria-label="Graphics">
            {GRAPHICS_QUALITIES.map((q) => <button key={q} type="button" role="radio" aria-checked={q === quality} onClick={() => setQuality(q)}>{NAMES[q]}</button>)}
          </div>
        ) : null}
        {game.capabilities.mute ? <button type="button" className="icon" aria-label={muted ? "Turn sound on" : "Turn sound off"} aria-pressed={muted} onClick={() => setMuted(!muted)}><Ico name={muted ? "mute" : "sound"} /></button> : null}
        {game.capabilities.restart && phase === "playing" ? <button type="button" className="icon wide-only" aria-label="Start over" onClick={() => { send("restart"); frame.current?.focus(); }}><Ico name="again" /></button> : null}
        <SaveButton slug={game.slug} title={game.title} />
        <button type="button" className="icon wide-only" aria-label={full ? "Leave full screen" : "Full screen"} onClick={toggleFull}><Ico name={full ? "shrink" : "full"} /></button>
      </div>
    </div>
  );
}

/** A one-time ticket that lets the finished run be sent to the leaderboard. */
async function newSession(slug: string): Promise<void> {
  scoreToken.clear();
  try {
    const s = await apiFetch<ScoreSessionDTO>(`/api/v1/games/${encodeURIComponent(slug)}/score-session`, { method: "POST", json: {} });
    scoreToken.set(s.token, s.expiresAt);
  } catch {
    scoreToken.clear();
  }
}
