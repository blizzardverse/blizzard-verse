/**
 * First-party analytics client. Events are batched and POSTed to
 * /api/v1/events (≤20 per request, uuid eventIds for server-side dedupe),
 * flushed with sendBeacon on pagehide. Nothing is queued or sent unless
 * consent allows it: "opt-in" mode needs an explicit grant, "notice" mode
 * runs unless the visitor declined.
 */
import { consentStore } from "./storage";

export type AnalyticsEventName =
  | "game_launch"
  | "game_session_start"
  | "game_session_end"
  | "game_fullscreen"
  | "favorite_added"
  | "favorite_removed"
  | "search_performed"
  | "category_view"
  | "game_impression"
  | "game_rating_submitted"
  | "score_submitted"
  // Monetization engagement (server: ANALYTICS_EVENTS). Not revenue: AdSense reports are the source of truth.
  | "ad_requested"
  | "ad_completed"
  | "ad_unavailable"
  | "ad_reward_prompt"
  | "ad_reward_accepted"
  | "ad_reward_completed"
  | "ad_reward_dismissed";

type Props = Record<string, string | number | boolean | null>;

interface QueuedEvent {
  eventId: string;
  name: AnalyticsEventName;
  gameSlug?: string;
  categorySlug?: string;
  props?: Props;
}

const ENDPOINT = "/api/v1/events";
const MAX_BATCH = 20;
const MAX_QUEUE = 200;
const FLUSH_DELAY_MS = 4000;

let consentMode: "opt-in" | "notice" = "opt-in";
/** Off when the server side of the site is not configured: nothing is queued or sent. */
let enabled = true;
let queue: QueuedEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

export function configureAnalytics(opts: { consentMode: "opt-in" | "notice"; enabled?: boolean }): void {
  consentMode = opts.consentMode;
  enabled = opts.enabled ?? true;
  if (!listening && typeof window !== "undefined") {
    listening = true;
    window.addEventListener("pagehide", () => flush(true));
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush(true);
    });
  }
}

export function analyticsAllowed(mode = consentMode): boolean {
  const c = consentStore.get();
  if (c?.value === "denied") return false;
  return mode === "notice" || c?.value === "granted";
}

export function uuid(): string {
  const c = typeof crypto !== "undefined" ? crypto : undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const b = new Uint8Array(16);
  if (c) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function track(name: AnalyticsEventName, data: { gameSlug?: string; categorySlug?: string; props?: Props } = {}): void {
  if (typeof window === "undefined" || !enabled || !analyticsAllowed()) return;
  if (queue.length >= MAX_QUEUE) queue.shift();
  queue.push({ eventId: uuid(), name, ...data });
  if (queue.length >= MAX_BATCH) flush(false);
  else if (!timer) timer = setTimeout(() => flush(false), FLUSH_DELAY_MS);
}

/** Drop everything queued (e.g. after consent is withdrawn). */
export function discardQueue(): void {
  queue = [];
  if (timer) clearTimeout(timer);
  timer = null;
}

export function flush(unloading: boolean): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!queue.length) return;
  if (!analyticsAllowed()) {
    discardQueue();
    return;
  }
  while (queue.length) {
    const events = queue.splice(0, MAX_BATCH);
    const body = JSON.stringify({ events, consent: true });
    if (unloading && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const ok = navigator.sendBeacon(ENDPOINT, new Blob([body], { type: "application/json" }));
      if (ok) continue;
    }
    void fetch(ENDPOINT, { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true, credentials: "same-origin", mode: "same-origin" }).catch(
      () => undefined,
    );
  }
}
