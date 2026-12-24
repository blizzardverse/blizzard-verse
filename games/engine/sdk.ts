/**
 * BlizzardVerse game bridge (SDK v2 protocol + `pref`, `progress`, `failed`, `fullscreen` and `leave`).
 *
 * A game never touches the page around it, its cookies or its storage. Mute state, saved progress, scores, achievements and ad breaks all go through
 * postMessage, and the host validates every message. Google's ad script never runs in here:
 * a game asks for a break at a real transition, the page decides, pauses the game and shows it.
 */
export type Quality = "auto" | "low" | "medium" | "high";
type Payload = Record<string, any>;
type Listener = (p: Payload) => void;

const listeners: Record<string, Listener[]> = {};
export const host = { muted: false, saved: null as any, quality: "auto" as Quality, ready: false, /** The page shows the game on the whole screen or window. */ full: false, /** The page already showed a Play button. */ autostart: false, /** The player is signed in: saves also go to the account. */ account: false, ads: { interstitial: false, rewarded: [] as string[] } };
const embedded = typeof window !== "undefined" && window.parent !== window;

function post(type: string, payload: Payload = {}) { try { window.parent.postMessage({ bv: 1, type, payload }, "*"); } catch { /* still playable standalone */ } }
function emit(type: string, p: Payload) { for (const l of listeners[type] ?? []) { try { l(p); } catch (e) { console.error(e); } } }
const isQ = (q: unknown): q is Quality => q === "auto" || q === "low" || q === "medium" || q === "high";
const cleanName = (s: string, max = 40) => String(s).toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, max) || "transition";
const num = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);

interface Pending { id: string; kind: "break" | "reward"; paused: boolean; mutedBefore: boolean; timer: number; resolve: (r: any) => void }
let pending: Pending | null = null;
let seq = 0;
const FIRST_REPLY_MS = 10_000; // the page must acknowledge within this time
const MAX_HOLD_MS = 150_000; // absolute cap for one break, so a run can never deadlock

function settle(result: unknown) {
  const p = pending; if (!p) return; pending = null; clearTimeout(p.timer);
  if (p.paused) { host.muted = p.mutedBefore; emit("adresume", {}); }
  p.resolve(result);
}
function arm(ms: number) { const p = pending; if (!p) return; clearTimeout(p.timer); p.timer = window.setTimeout(() => { if (pending === p) settle(p.kind === "reward" ? { granted: false, outcome: "unavailable" } : { outcome: "timeout" }); }, ms); }
function ask(kind: Pending["kind"], type: string, payload: Payload): Promise<any> {
  const none = kind === "reward" ? { granted: false, outcome: "unavailable" } : { outcome: "skipped" };
  const ok = embedded && host.ready && !pending && (kind === "reward" ? host.ads.rewarded.includes(payload.name) : host.ads.interstitial);
  if (!ok) return Promise.resolve(none);
  return new Promise((resolve) => {
    const id = `a${Date.now().toString(36)}-${(++seq).toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
    pending = { id, kind, paused: false, mutedBefore: host.muted, timer: 0, resolve };
    arm(FIRST_REPLY_MS); post(type, { ...payload, id });
  });
}
function onAd(type: string, p: Payload) {
  const c = pending; if (!c || p.id !== c.id) return;
  if (type === "ad_pause") { if (!c.paused) { c.paused = true; c.mutedBefore = host.muted; emit("adpause", {}); } arm(MAX_HOLD_MS); }
  else if (type === "ad_resume") { if (c.paused) { c.paused = false; emit("adresume", {}); } }
  else if (type === "reward_prompt") arm(MAX_HOLD_MS);
  else if (type === "ad_break_done") { if (c.kind === "break") settle({ outcome: ["shown", "unavailable", "timeout"].includes(p.outcome) ? p.outcome : "skipped" }); }
  else if (c.kind === "reward") { if (type === "reward_granted") settle({ granted: true, outcome: "granted" }); else if (type === "reward_dismissed") settle({ granted: false, outcome: "dismissed" }); else if (type === "reward_unavailable") settle({ granted: false, outcome: "unavailable" }); }
}

if (typeof window !== "undefined") window.addEventListener("message", (e) => {
  if (e.source !== window.parent) return; // only the embedding page may talk to the game
  const m = e.data; if (!m || m.bv !== 1 || typeof m.type !== "string") return;
  const p: Payload = m.payload && typeof m.payload === "object" ? m.payload : {};
  if (m.type.startsWith("ad_") || m.type.startsWith("reward_")) { if (typeof p.id === "string") onAd(m.type, p); return; }
  if (m.type === "init") {
    host.muted = !!p.muted; host.saved = p.saved ?? null; host.autostart = p.autostart === true; host.account = p.account === true; if (isQ(p.quality)) host.quality = p.quality;
    const a = p.ads && typeof p.ads === "object" ? p.ads : {}; host.ads = { interstitial: a.interstitial === true, rewarded: Array.isArray(a.rewarded) ? a.rewarded.filter((x: unknown) => typeof x === "string" && /^[a-z0-9-]{1,40}$/.test(x)).slice(0, 8) : [] };
    host.ready = true;
  }
  if (m.type === "mute") host.muted = !!p.muted;
  if (m.type === "full") host.full = p.on === true;
  if (m.type === "quality" && isQ(p.quality)) host.quality = p.quality;
  emit(m.type, p);
});

export const BV = {
  embedded,
  on(type: string, cb: Listener) { (listeners[type] ??= []).push(cb); if (type === "init" && host.ready) cb({}); },
  /** Said again until the page answers: the first one can arrive before the page listens. */
  ready() { const say = () => post("ready", { restart: true, mute: true, save: true }); say(); if (!embedded) return; let n = 0; const t = window.setInterval(() => { if (host.ready || ++n > 40) clearInterval(t); else say(); }, 350); },
  /** How much has loaded, 0 to 1. At 1 the game can be played and the page takes its loader away. */
  progress(value: number) { if (embedded) post("progress", { value: Math.max(0, Math.min(1, Math.round(value * 1000) / 1000)) }); },
  /** The game can't go on by itself: its files never came, it couldn't start, or the graphics driver gave up. */
  failed(why: "files" | "start" | "lost") { if (embedded) post("failed", { why }); },
  /** Asks the page for the full screen, or to leave it. A key press in here counts as one on the page. */
  fullscreen(on?: boolean) { if (embedded) { post("fullscreen", on === undefined ? {} : { on }); return; } const d = document; if (on === false || d.fullscreenElement) void d.exitFullscreen?.().catch(() => undefined); else void d.documentElement.requestFullscreen?.().catch(() => undefined); },
  /** Back to the page the game was opened from. */
  leave() { if (embedded) post("leave", {}); },
  save(data: unknown) { post("save", { data }); },
  score(n: number) { post("score", { score: num(n) }); },
  gameOver(score: number, d: { durationMs: number; stats?: Payload; replay?: unknown }) { post("gameover", { score: num(score), durationMs: num(d.durationMs), stats: d.stats ?? {}, replay: d.replay ?? null }); },
  achievement(id: string) { post("achievement", { id: String(id).slice(0, 64) }); },
  /** Tells the page the player changed graphics or sound inside the game, so both stay in step. */
  pref(p: { quality?: Quality; muted?: boolean }) { post("pref", p); },
  canReward: (name: string) => embedded && host.ready && !pending && host.ads.rewarded.includes(name),
  /** Only at a real transition (level cleared, or starting another run). */
  requestBreak: (name: string): Promise<{ outcome: string }> => ask("break", "ad_break_request", { breakType: "next", name: cleanName(name, 64) }),
  /** Optional reward the player chooses. Grant it only when `granted` is true. */
  requestReward: (name: string, label: string): Promise<{ granted: boolean; outcome: string }> => ask("reward", "ad_reward_request", { name: cleanName(name), label: label.slice(0, 80) }),
};
