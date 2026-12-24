"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import type { PublicGame } from "@/server/content";
import type { ScoreResultDTO, ScoreSessionDTO } from "@/types/dto";
import type { H5GameEligibility } from "@/types/monetization";
import { flush, freshen, savedHere, signedIn } from "@/lib/client/account";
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

export type PlayerGame = Pick<PublicGame, "slug" | "title" | "theme" | "lockup" | "art" | "cover" | "launch" | "capabilities" | "achievements" | "aspectRatio" | "category" | "orientation"> & { scored: boolean; lowerIsBetter: boolean };
type Phase = "poster" | "loading" | "playing" | "failed" | "no3d";
type Trouble = "files" | "start" | "lost";

/** Uploaded games only say when they are ready. */
const LOAD_TIMEOUT_MS = 30_000;
/** Built-in games report how far they have loaded. No word at all, or a bar that stands still, means something got lost on the way. */
const FIRST_SIGN_MS = 8_000, STANDSTILL_MS = 40_000;
/** How often a game is started again by itself before the player is asked. */
const RETRIES = 2;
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

/** Fetches everything a game needs into the browser's cache while its poster still shows, so Play starts it at once. */
function fetchAhead(url: string): () => void {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (c?.saveData || /2g|3g/.test(c?.effectiveType ?? "")) return () => {};
  const stop = new AbortController();
  const t = window.setTimeout(() => {
    void fetch(url, { signal: stop.signal }).then((r) => r.text()).then((html) => {
      for (const [, file] of html.matchAll(/(?:href|src)="(\.\.\/_a\/[\w./?=-]+)"/g)) {
        const l = document.createElement("link");
        l.rel = "prefetch"; l.crossOrigin = "anonymous"; l.href = new URL(file ?? "", new URL(url, window.location.href)).href;
        document.head.append(l);
      }
    }).catch(() => undefined);
  }, 1500);
  return () => { window.clearTimeout(t); stop.abort(); };
}

const small = () => window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 760;
/** A phone or tablet held upright. */
const UPRIGHT = "(pointer: coarse) and (orientation: portrait)";
const onUpright = (f: () => void) => { const m = window.matchMedia(UPRIGHT); m.addEventListener("change", f); return () => m.removeEventListener("change", f); };
type Turnable = ScreenOrientation & { lock?: (o: "landscape") => Promise<void> };
/** Phones that allow it (Android, in full screen) turn the picture themselves and keep it that way. */
const lockWide = () => { try { void Promise.resolve((window.screen.orientation as Turnable | undefined)?.lock?.("landscape")).catch(() => undefined); } catch { /* not here */ } };
const unlockWide = () => { try { window.screen.orientation?.unlock?.(); } catch { /* never locked */ } };
const origin = () => window.location.origin;

export function Player({ game, record, h5, keepDays }: { game: PlayerGame; record: boolean; h5: H5GameEligibility; keepDays: number }) {
  const say = useNotice();
  const prefs = useStore(prefsStore);
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [phase, setPhase] = useState<Phase>("poster");
  const [attempt, setAttempt] = useState(0);
  const [trouble, setTrouble] = useState<Trouble>("files");
  const retries = useRef(0), loaded = useRef(0), bar = useRef<HTMLElement>(null), watch = useRef<(ms: number) => void>(() => {});
  const [cover, setCover] = useState(false);
  const [full, setFull] = useState(false);
  const rewarded = useRef(false);
  const top = useRef(0);
  const page = useSyncExternalStore(() => () => {}, origin, () => "");
  const launch = game.launch;
  const muted = prefs.sound === "off", quality = prefs.graphics;
  const sandbox = launch ? sandboxFor(launch.kind, launch.url, page) : SANDBOX_PACKAGE;
  const own = launch?.kind === "built-in";
  /** Made for a wide picture: on phones it only plays sideways. */
  const wide = game.orientation === "landscape";
  const upright = useSyncExternalStore(onUpright, () => window.matchMedia(UPRIGHT).matches, () => false);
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
    retries.current = 0;
    top.current = window.scrollY;
    setPhase("loading");
    recordRecent({ id: game.slug, slug: game.slug }, keepDays);
    if (small()) {
      setCover(true);
      if (window.location.hash !== "#play") window.history.pushState(window.history.state, "", "#play");
      const el = box.current as FullEl | null;
      void Promise.resolve(el?.requestFullscreen ? el.requestFullscreen({ navigationUI: "hide" }) : el?.webkitRequestFullscreen?.()).then(() => { if (wide) lockWide(); }).catch(() => undefined);
    }
  }, [launch, game.slug, keepDays, wide]);

  const stop = useCallback(() => {
    setPhase("poster");
    setCover(false);
    unlockWide();
    // back where the game was opened, and once more when the browser has left the full screen, which moves the page
    const back = () => window.requestAnimationFrame(() => window.scrollTo({ top: top.current, behavior: "instant" }));
    back();
    if (fullEl()) void leaveFull().then(back);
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
    d.style.setProperty("overflow-anchor", "none"); // the page grows back when the game goes, and browsers would slide it along with its text
    return () => { d.style.overflow = ""; window.setTimeout(() => d.style.removeProperty("overflow-anchor"), 1000); };
  }, [cover]);

  useEffect(() => {
    const on = () => { const mine = fullEl() === box.current; setFull(mine); if (mine) frame.current?.focus(); };
    document.addEventListener("fullscreenchange", on);
    document.addEventListener("webkitfullscreenchange", on);
    return () => { document.removeEventListener("fullscreenchange", on); document.removeEventListener("webkitfullscreenchange", on); };
  }, []);

  /** Back to the page. The address goes back too, so the back button does not have to be pressed twice. */
  const leave = useCallback(() => { if (window.location.hash === "#play") window.history.back(); else stop(); }, [stop]);

  /** Builds the frame anew, which is all a refresh of the page would do. */
  const again = useCallback((why: Trouble) => {
    if (own && retries.current < RETRIES) { retries.current += 1; setAttempt((a) => a + 1); return; }
    setTrouble(why);
    setPhase("failed");
  }, [own]);

  // Watches over a game that is loading. A busy device gets a moment to deliver what it had to say before anything is started over.
  useLayoutEffect(() => {
    if (phase !== "loading") return;
    let t = 0, grace = 0;
    loaded.current = 0;
    watch.current = (ms) => { window.clearTimeout(t); window.clearTimeout(grace); t = window.setTimeout(() => { grace = window.setTimeout(() => again("files"), 2500); }, ms); };
    watch.current(own ? FIRST_SIGN_MS : LOAD_TIMEOUT_MS);
    return () => { window.clearTimeout(t); window.clearTimeout(grace); watch.current = () => {}; };
  }, [phase, attempt, own, again]);

  useEffect(() => (own && phase === "poster" && launch ? fetchAhead(launch.url) : undefined), [own, phase, launch]);

  // Signed in: the account may know more than this browser. Asked while the poster shows, so nobody waits for it; what was saved last goes out when the page closes.
  const newest = useRef<Promise<void> | null>(null);
  useEffect(() => { if (own && phase === "poster") newest.current = freshen(game.slug); }, [own, phase, game.slug]);
  useEffect(() => {
    if (!own) return;
    const out = () => { if (signedIn()) void flush(true).catch(() => undefined); };
    const hide = () => { if (document.visibilityState === "hidden") out(); };
    window.addEventListener("pagehide", out);
    document.addEventListener("visibilitychange", hide);
    return () => { window.removeEventListener("pagehide", out); document.removeEventListener("visibilitychange", hide); out(); };
  }, [own]);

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

  /** The F key, Esc and the button. Without a wish it changes to the other state. */
  const toggleFull = async (want?: boolean) => {
    const is = Boolean(fullEl());
    if (is || cover) {
      if (want === true) return;
      if (is) void leaveFull();
      if (want === false || !is) setCover(false);
      return;
    }
    if (want === false) return;
    const el = box.current as FullEl | null;
    if (!el?.requestFullscreen && !el?.webkitRequestFullscreen) { setCover(true); return; } // iPhones only allow it for videos: fill the window instead
    try { await (el.requestFullscreen ? el.requestFullscreen({ navigationUI: "hide" }) : el.webkitRequestFullscreen?.()); track("game_fullscreen", { gameSlug: game.slug }); } catch { setCover(true); }
  };

  const handler = useRef<(m: GameMessage) => void>(() => {});
  useEffect(() => {
    handler.current = (m) => {
      switch (m.type) {
        case "ready":
          if (!own) setPhase("playing");
          send("full", { on: full || cover });
          void (newest.current ?? Promise.resolve()).then(() => {
            send("init", { muted, quality, autostart: true, saved: m.caps.save ? readGameSave(game.slug) : null, ...(own ? { account: signedIn() } : {}), ...(ads.initAds ? { ads: ads.initAds } : {}) });
            frame.current?.focus();
          });
          break;
        case "progress":
          if (!own || m.value <= loaded.current) break;
          loaded.current = m.value;
          if (bar.current) bar.current.style.transform = `scaleX(${m.value})`;
          watch.current(STANDSTILL_MS);
          if (m.value < 1) break;
          retries.current = 0;
          flushSync(() => setPhase("playing")); // the loader goes now, not after the game's first busy moment
          frame.current?.focus();
          break;
        case "failed":
          if (!own) break;
          if (m.why === "lost") retries.current = RETRIES; // a run was going on, so the player decides
          again(m.why);
          break;
        case "fullscreen": if (own) void toggleFull(m.on); break;
        case "leave": if (own && (cover || full)) leave(); break;
        case "pref":
          prefsStore.set({ ...prefsStore.get(), ...(m.quality ? { graphics: m.quality } : {}), ...(m.muted !== undefined ? { sound: m.muted ? "off" : "on" } : {}) });
          break;
        case "gameover": void submit(m); break;
        case "save": if (writeGameSave(game.slug, m.data) && own) savedHere(game.slug); break;
        case "achievement": unlocked(m.id); break;
        case "ad_break_request":
        case "ad_reward_request": ads.handle(m); break;
        default: break;
      }
    };
  });

  // Only the current frame may talk to the page, and every message is checked and rate-limited.
  // Before paint: a game that comes from the cache says "ready" at once, and nobody would hear it.
  useLayoutEffect(() => {
    if (!running) return;
    const guard = createBridgeGuard({ getSource: () => frame.current?.contentWindow ?? null, expectedOrigin: expected });
    const on = (e: MessageEvent) => { const m = guard.accept({ source: e.source, origin: e.origin, data: e.data }); if (m) handler.current(m); };
    window.addEventListener("message", on);
    return () => { guard.dispose(); window.removeEventListener("message", on); };
  }, [running, expected, attempt]);

  const setQuality = (q: GraphicsQuality) => { prefsStore.set({ ...prefsStore.get(), graphics: q }); send("quality", { quality: q }); frame.current?.focus(); };
  const setMuted = (m: boolean) => { prefsStore.set({ ...prefsStore.get(), sound: m ? "off" : "on" }); send("mute", { muted: m }); frame.current?.focus(); };
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = (e) => {
      if (e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element | null)?.closest?.("input, textarea, select, dialog, [contenteditable]")) return;
      if (e.code === "KeyF") { e.preventDefault(); void toggleFull(); } else if (e.code === "Escape" && cover) void toggleFull(false);
    };
  });
  useEffect(() => {
    if (!running) return;
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [running]);
  useEffect(() => { if (running) send("full", { on: full || cover }); }, [running, full, cover, send]);

  const [rw, rh] = game.aspectRatio.split(":").map(Number);
  /** The phone is upright and would not turn the picture: the page turns it, and the player turns the phone. */
  const turn = wide && upright && phase !== "poster" && (cover || full);
  return (
    <div ref={box} className="player on-dark" data-cover={cover} data-full={full} data-turn={turn} data-phase={phase} style={{ "--ratio": own ? undefined : `${rw || 16} / ${rh || 9}` } as CSSProperties}>
      <div className="player-in">
      <div className="player-view" data-fixed={!own}>
        {running && launch && page ? (
          <iframe
            key={attempt}
            ref={frame}
            // eslint-disable-next-line bv-frontend/no-unsafe-href -- our own path for built-in games, or an address the server built or validated
            src={own && attempt ? `${launch.url}&a=${attempt}` : launch.url}
            title={game.title}
            sandbox={sandbox}
            allow={FRAME_ALLOW}
            referrerPolicy={own ? undefined : "no-referrer"}
            onLoad={() => {
              frame.current?.focus();
              if (!own) window.setTimeout(() => setPhase((p) => (p === "loading" ? "playing" : p)), 4000);
              else if (loaded.current === 0) watch.current(1500); // a page came, but not the game's: an error page from the browser or the server
            }}
          />
        ) : (
          <World game={game} first heading="h1" />
        )}
        {phase === "poster" ? (
          <div className="player-go">
            {launch ? <button type="button" className="btn big" onClick={start}><Ico name="play" /> Play<span className="vh"> {game.title}</span></button> : <p>This game can’t be played right now.</p>}
          </div>
        ) : null}
        {phase === "loading" ? <div className="player-wait" role="status"><span className="vh">Loading {game.title}</span>{own ? <i className="player-meter"><u key={attempt} ref={bar} /></i> : null}{turn ? <p className="player-turn"><i aria-hidden="true" />Turn your phone sideways</p> : null}</div> : null}
        {phase === "failed" ? (
          <div className="player-fail" role="alert">
            <p>{trouble === "lost" ? `Your device stopped drawing ${game.title}. That can happen when many games or tabs are open.` : trouble === "start" ? `${game.title} couldn’t start. Close other games and tabs, then try again.` : `${game.title} is taking too long to load. Check your connection, then try again.`}</p>
            <button type="button" className="btn" onClick={() => { retries.current = 0; setAttempt((a) => a + 1); setPhase("loading"); }}><Ico name="again" /> Try again</button>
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
        {cover ? <button type="button" className="icon" aria-label="Leave the game" onClick={leave}><Ico name="back" /></button> : null}
        <b className="player-name">{game.title}</b>
        {own ? (
          <div className="grades" role="radiogroup" aria-label="Graphics">
            {GRAPHICS_QUALITIES.map((q) => <button key={q} type="button" role="radio" aria-checked={q === quality} onClick={() => setQuality(q)}>{NAMES[q]}</button>)}
          </div>
        ) : null}
        {game.capabilities.mute ? <button type="button" className="icon" aria-label={muted ? "Turn sound on" : "Turn sound off"} aria-pressed={muted} onClick={() => setMuted(!muted)}><Ico name={muted ? "mute" : "sound"} /></button> : null}
        {game.capabilities.restart && phase === "playing" ? <button type="button" className="icon wide-only" aria-label="Start over" onClick={() => { send("restart"); frame.current?.focus(); }}><Ico name="again" /></button> : null}
        <SaveButton slug={game.slug} title={game.title} />
        <button type="button" className="icon wide-only" aria-label={full ? "Leave full screen" : "Full screen"} aria-keyshortcuts="f" title={full ? "Leave full screen (Esc)" : "Full screen (F)"} onClick={() => void toggleFull()}><Ico name={full ? "shrink" : "full"} /></button>
      </div>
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
