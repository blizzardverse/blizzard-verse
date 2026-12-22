/** Client helpers for game hydration and the daily challenge. */
import type { DailyChallengeDTO, GameCardDTO } from "@/types/dto";
import { apiFetch } from "./api";

function pickArray<T>(data: unknown, keys: string[]): T[] | null {
  if (Array.isArray(data)) return data as T[];
  if (typeof data === "object" && data !== null) {
    for (const k of keys) {
      const v = (data as Record<string, unknown>)[k];
      if (Array.isArray(v)) return v as T[];
    }
  }
  return null;
}

/** POST /api/v1/games/by-ids — published games in the requested order (max 60). */
export async function fetchGamesByIds(ids: string[], signal?: AbortSignal): Promise<GameCardDTO[]> {
  const unique = [...new Set(ids)].slice(0, 60);
  if (!unique.length) return [];
  const data = await apiFetch<unknown>("/api/v1/games/by-ids", { method: "POST", json: { ids: unique }, signal });
  return pickArray<GameCardDTO>(data, ["games", "items"]) ?? [];
}

export async function fetchDailyChallenge(signal?: AbortSignal): Promise<DailyChallengeDTO | null> {
  const data = await apiFetch<unknown>("/api/v1/daily-challenge", { signal });
  if (typeof data !== "object" || data === null) return null;
  const v = "challenge" in data ? (data as { challenge: unknown }).challenge : data;
  if (typeof v === "object" && v !== null && "game" in v && "goal" in v) return v as DailyChallengeDTO;
  return null;
}
