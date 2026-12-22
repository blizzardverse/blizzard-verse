"use client";
/** Minimal hooks over the local stores (useSyncExternalStore, no extra memoization). */
import { useSyncExternalStore } from "react";
import { consentStore, favoritesStore, nicknameStore, prefsStore, recentStore, achievementsStore, scoresStore, dismissedStore, type Store } from "./storage";

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, () => store.fallback);
}

export const useFavorites = () => useStore(favoritesStore);
export const useRecent = () => useStore(recentStore);
export const usePrefs = () => useStore(prefsStore);
export const useNickname = () => useStore(nicknameStore);
export const useConsent = () => useStore(consentStore);
export const useAchievements = () => useStore(achievementsStore);
export const useScores = () => useStore(scoresStore);
export const useDismissed = () => useStore(dismissedStore);

export function useIsFavorite(gameId: string): boolean {
  return useFavorites().some((f) => f.id === gameId);
}

const noopSubscribe = () => () => {};
/** true after hydration; false during SSR and the hydration pass. */
export function useHydrated(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}
