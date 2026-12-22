"use client";
/**
 * Motion gates shared by every component in src/components/motion.
 *
 * Motion is allowed only when ALL of these hold:
 * - the OS does not ask for reduced motion (`prefers-reduced-motion: reduce`);
 * - the site's own preference (Preferences.motion in src/lib/client/storage)
 *   is not "reduce" — read from the store AND from `html[data-motion]`, which
 *   SiteConfigProvider mirrors, so either source wins;
 * - we are hydrated (server snapshot is "no motion", so SSR output is static).
 *
 * Pointer effects (spotlight, magnet) additionally need a fine, hovering
 * pointer: touch never sees them.
 */
import { useSyncExternalStore } from "react";
import { prefsStore } from "@/lib/client/storage";

const REDUCE_Q = "(prefers-reduced-motion: reduce)";
const FINE_Q = "(hover: hover) and (pointer: fine)";
const ROOMY_Q = "(min-width: 768px)";

const mq = (q: string): boolean => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(q).matches;

/** Imperative check for event handlers and effects. */
export function motionAllowedNow(): boolean {
  if (typeof window === "undefined") return false;
  if (mq(REDUCE_Q)) return false;
  if (document.documentElement.dataset.motion === "reduce") return false;
  return prefsStore.get().motion !== "reduce";
}

export const pointerFineNow = (): boolean => mq(FINE_Q);

/** Data saver or a small screen: skip decorative canvases entirely. */
export function lightweightNow(): boolean {
  if (!mq(ROOMY_Q)) return true;
  const nav = typeof navigator === "undefined" ? undefined : (navigator as Navigator & { connection?: { saveData?: boolean } });
  return nav?.connection?.saveData === true;
}

function subscribeMotion(cb: () => void): () => void {
  const media = window.matchMedia(REDUCE_Q);
  media.addEventListener("change", cb);
  const unsubPrefs = prefsStore.subscribe(cb);
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
  return () => {
    media.removeEventListener("change", cb);
    unsubPrefs();
    mo.disconnect();
  };
}

function subscribeQueries(cb: () => void): () => void {
  const lists = [FINE_Q, ROOMY_Q].map((q) => window.matchMedia(q));
  lists.forEach((l) => l.addEventListener("change", cb));
  return () => lists.forEach((l) => l.removeEventListener("change", cb));
}

const serverFalse = () => false;

/** Reactive version of motionAllowedNow(). false on the server and during hydration. */
export function useMotionAllowed(): boolean {
  return useSyncExternalStore(subscribeMotion, motionAllowedNow, serverFalse);
}

/** true when motion is allowed AND the pointer is fine (mouse/trackpad). */
export function usePointerMotion(): boolean {
  const motion = useMotionAllowed();
  const fine = useSyncExternalStore(subscribeQueries, pointerFineNow, serverFalse);
  return motion && fine;
}

/** true when a decorative canvas may run: motion allowed, roomy screen, no data saver. */
export function useAmbientMotion(): boolean {
  const motion = useMotionAllowed();
  const roomy = useSyncExternalStore(subscribeQueries, () => !lightweightNow(), serverFalse);
  return motion && roomy;
}
