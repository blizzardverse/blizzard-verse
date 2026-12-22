/**
 * Safe, versioned local storage for anonymous player data.
 * - Uses localStorage when available, falls back to an in-memory map
 *   (Safari private mode, disabled storage, quota errors, SSR).
 * - Every value is validated on read; corrupt data resets to the fallback.
 *   Reads go through safeJsonParse (no __proto__/constructor/prototype keys,
 *   size + depth caps).
 * - Stores expose subscribe/get for useSyncExternalStore with stable snapshots.
 * - SECURITY: this is the ONLY module allowed to touch localStorage /
 *   sessionStorage (ESLint `bv-frontend/no-direct-web-storage`). It refuses
 *   to persist credentials: key names that look like token/secret/session/
 *   password/csrf/auth, and values that look like JWTs or bearer tokens.
 *   Credentials belong in memory (src/lib/security/memory-token.ts) or in
 *   HttpOnly cookies set by the server.
 */
import { safeJsonParse } from "@/lib/security/json";

export interface KVBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const PREFIX = "bv:v1:";
/** Prefix for per-tab admin UI state in sessionStorage; wiped by logoutCleanup(). */
export const ADMIN_SESSION_PREFIX = "bv:admin:";

/* ---------- credential guard ---------- */

const SENSITIVE_KEY = /token|secret|session|password|passwd|csrf|auth|bearer|api[-_]?key|jwt|cookie|credential/i;
const JWT_LIKE = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/;
const BEARER_LIKE = /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/i;
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----/;

/** Why a key/value pair must not be persisted, or null if it's fine. */
export function storageViolation(key: string, value: string): string | null {
  if (SENSITIVE_KEY.test(key)) return `key "${key}" looks like a credential`;
  if (JWT_LIKE.test(value)) return "value looks like a JWT";
  if (BEARER_LIKE.test(value)) return "value looks like a bearer token";
  if (PRIVATE_KEY.test(value)) return "value contains a private key";
  return null;
}

function refuse(key: string, reason: string): false {
  if (process.env.NODE_ENV !== "production") {
    console.warn(`[security] storage.ts refused to persist ${key}: ${reason}. Keep credentials in memory (MemoryToken) or HttpOnly cookies.`);
  }
  return false;
}

/** Max size of a single persisted value (largest legitimate value is a 32 KB game save). */
const MAX_VALUE_BYTES = 256 * 1024;
export const MAX_SAVE_BYTES = 32 * 1024;
export const MAX_RECENT = 60;
export const MAX_FAVORITES = 60;
export const MAX_ACHIEVEMENTS = 200;
export const MAX_SCORES = 100;

export function createMemoryBackend(): KVBackend {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

const memory = createMemoryBackend();
let resolved: KVBackend | null = null;
let override: KVBackend | null = null;

/** Test hook: force a backend (pass null to reset detection). */
export function setStorageBackend(b: KVBackend | null): void {
  override = b;
  resolved = null;
}

function detect(): KVBackend {
  if (override) return override;
  if (resolved) return resolved;
  try {
    const ls = typeof window !== "undefined" ? window.localStorage : undefined;
    if (ls) {
      const probe = `${PREFIX}probe`;
      ls.setItem(probe, "1");
      ls.removeItem(probe);
      resolved = ls;
      return ls;
    }
  } catch {
    /* blocked or unavailable */
  }
  resolved = memory;
  return memory;
}

export function rawGet(name: string): string | null {
  const key = PREFIX + name;
  try {
    const v = detect().getItem(key);
    return v ?? memory.getItem(key);
  } catch {
    return memory.getItem(key);
  }
}

/** Returns false if the value was refused by the credential guard or could not be stored anywhere. */
export function rawSet(name: string, value: string): boolean {
  const key = PREFIX + name;
  const violation = storageViolation(name, value);
  if (violation) return refuse(key, violation);
  try {
    detect().setItem(key, value);
    memory.removeItem(key);
  } catch {
    // Quota exceeded or storage revoked: keep it for this session.
    memory.setItem(key, value);
  }
  emit(name);
  return true;
}

export function rawRemove(name: string): void {
  const key = PREFIX + name;
  try {
    detect().removeItem(key);
  } catch {
    /* ignore */
  }
  memory.removeItem(key);
  emit(name);
}

/* ---------- change notifications ---------- */

const listeners = new Map<string, Set<() => void>>();
let storageListening = false;

function emit(name: string): void {
  listeners.get(name)?.forEach((cb) => cb());
}

export function subscribeKey(name: string, cb: () => void): () => void {
  let set = listeners.get(name);
  if (!set) listeners.set(name, (set = new Set()));
  set.add(cb);
  if (!storageListening && typeof window !== "undefined") {
    storageListening = true;
    // Keep tabs in sync.
    window.addEventListener("storage", (e) => {
      if (e.key?.startsWith(PREFIX)) emit(e.key.slice(PREFIX.length));
    });
  }
  return () => {
    set.delete(cb);
  };
}

/* ---------- typed stores ---------- */

export interface Store<T> {
  get(): T;
  set(value: T): void;
  update(fn: (prev: T) => T): void;
  subscribe(cb: () => void): () => void;
  /** Server snapshot: always the fallback (storage is client-only). */
  fallback: T;
}

export function createStore<T>(name: string, parse: (v: unknown) => T | null, fallback: T): Store<T> {
  let lastRaw: string | null | undefined;
  let lastValue: T = fallback;
  const get = (): T => {
    const raw = rawGet(name);
    if (raw === lastRaw) return lastValue;
    lastRaw = raw;
    if (raw === null) {
      lastValue = fallback;
    } else {
      try {
        lastValue = parse(safeJsonParse(raw, { maxBytes: MAX_VALUE_BYTES, maxDepth: 16 })) ?? fallback;
      } catch {
        lastValue = fallback;
      }
    }
    return lastValue;
  };
  const set = (value: T) => {
    rawSet(name, JSON.stringify(value));
  };
  return {
    get,
    set,
    update: (fn) => set(fn(get())),
    subscribe: (cb) => subscribeKey(name, cb),
    fallback,
  };
}

/* ---------- validators ---------- */

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown, max = 200): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function arrayOf<T>(guard: (v: unknown) => v is T, max: number) {
  return (v: unknown): T[] | null => (Array.isArray(v) ? v.filter(guard).slice(0, max) : null);
}

export interface GameRef {
  id: string;
  slug: string;
  at: number; // epoch ms
}
const isGameRef = (v: unknown): v is GameRef => isObj(v) && isStr(v.id, 64) && isStr(v.slug, 120) && isNum(v.at);

export interface AchievementRecord {
  gameId: string;
  slug: string;
  gameTitle: string;
  id: string;
  name: string;
  at: number;
}
const isAchievement = (v: unknown): v is AchievementRecord =>
  isObj(v) && isStr(v.gameId, 64) && isStr(v.slug, 120) && isStr(v.gameTitle, 200) && isStr(v.id, 64) && isStr(v.name, 200) && isNum(v.at);

export interface ScoreRecord {
  slug: string;
  gameTitle: string;
  score: number;
  status: "accepted" | "flagged" | "rejected";
  verified: boolean;
  at: number;
}
const isScore = (v: unknown): v is ScoreRecord =>
  isObj(v) &&
  isStr(v.slug, 120) &&
  isStr(v.gameTitle, 200) &&
  isNum(v.score) &&
  (v.status === "accepted" || v.status === "flagged" || v.status === "rejected") &&
  typeof v.verified === "boolean" &&
  isNum(v.at);

/** "auto" lets the game measure its own frame rate and pick a level. */
export type GraphicsQuality = "auto" | "low" | "medium" | "high";
export const GRAPHICS_QUALITIES: readonly GraphicsQuality[] = ["auto", "low", "medium", "high"];
export interface Preferences {
  sound: "on" | "off";
  motion: "system" | "reduce";
  /** Sent to games through the SDK (init + "quality" messages); games pick their detail level. */
  graphics: GraphicsQuality;
}
export const DEFAULT_PREFS: Preferences = { sound: "on", motion: "system", graphics: "auto" };
function parsePrefs(v: unknown): Preferences | null {
  if (!isObj(v)) return null;
  return {
    sound: v.sound === "off" ? "off" : "on",
    motion: v.motion === "reduce" ? "reduce" : "system",
    graphics: v.graphics === "low" || v.graphics === "medium" || v.graphics === "high" ? v.graphics : "auto",
  };
}

export type ConsentState = { value: "granted" | "denied"; at: number } | null;
function parseConsent(v: unknown): ConsentState {
  return isObj(v) && (v.value === "granted" || v.value === "denied") && isNum(v.at) ? { value: v.value, at: v.at } : null;
}

const NICKNAME_RE = /^[\p{L}\p{N} _.-]{1,24}$/u;
export function normalizeNickname(input: string): string | null {
  const v = input.trim().replace(/\s+/g, " ");
  return NICKNAME_RE.test(v) ? v : null;
}

/* ---------- pure list helpers (unit-tested) ---------- */

/** Drop entries older than the retention window, de-duplicate by id (newest wins), newest first, capped. */
export function pruneHistory<T extends { at: number; id?: string }>(
  list: T[],
  now: number,
  retentionDays: number,
  max: number,
  key: (item: T) => string = (i) => i.id ?? "",
): T[] {
  const cutoff = retentionDays > 0 ? now - retentionDays * 86_400_000 : -Infinity;
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of [...list].sort((a, b) => b.at - a.at)) {
    if (item.at < cutoff || item.at > now + 86_400_000) continue;
    const k = key(item);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
    if (out.length >= max) break;
  }
  return out;
}

/** Byte length of a JSON value as UTF-8; null if it can't be serialized. */
export function jsonByteLength(value: unknown): number | null {
  try {
    const s = JSON.stringify(value);
    if (s === undefined) return null;
    return new TextEncoder().encode(s).length;
  } catch {
    return null;
  }
}

/* ---------- concrete stores ---------- */

export const favoritesStore = createStore<GameRef[]>("favorites", arrayOf(isGameRef, MAX_FAVORITES), []);
export const recentStore = createStore<GameRef[]>("recent", arrayOf(isGameRef, MAX_RECENT), []);
export const achievementsStore = createStore<AchievementRecord[]>("achievements", arrayOf(isAchievement, MAX_ACHIEVEMENTS), []);
export const scoresStore = createStore<ScoreRecord[]>("scores", arrayOf(isScore, MAX_SCORES), []);
export const prefsStore = createStore<Preferences>("prefs", parsePrefs, DEFAULT_PREFS);
export const nicknameStore = createStore<string>("nickname", (v) => (typeof v === "string" ? normalizeNickname(v) : null), "");
export const consentStore = createStore<ConsentState>("consent", parseConsent, null);
export const dismissedStore = createStore<string[]>("dismissed", arrayOf((v): v is string => isStr(v, 64), 50), []);

export function recordRecent(game: { id: string; slug: string }, retentionDays: number, now = Date.now()): void {
  recentStore.update((prev) => pruneHistory([{ id: game.id, slug: game.slug, at: now }, ...prev], now, retentionDays, MAX_RECENT));
}

export function toggleFavorite(game: { id: string; slug: string }, now = Date.now()): boolean {
  const has = favoritesStore.get().some((f) => f.id === game.id);
  favoritesStore.update((prev) =>
    has ? prev.filter((f) => f.id !== game.id) : [{ id: game.id, slug: game.slug, at: now }, ...prev].slice(0, MAX_FAVORITES),
  );
  return !has;
}

export function recordAchievement(rec: AchievementRecord, retentionDays: number): boolean {
  const prev = achievementsStore.get();
  if (prev.some((a) => a.gameId === rec.gameId && a.id === rec.id)) return false;
  achievementsStore.set(pruneHistory([rec, ...prev], rec.at, retentionDays, MAX_ACHIEVEMENTS, (a) => `${a.gameId}:${a.id}`));
  return true;
}

export function recordScore(rec: ScoreRecord, retentionDays: number): void {
  scoresStore.update((prev) => pruneHistory([rec, ...prev], rec.at, retentionDays, MAX_SCORES, (s) => `${s.slug}:${s.at}`));
}

export function clearHistory(): void {
  recentStore.set([]);
  achievementsStore.set([]);
  scoresStore.set([]);
}

/* ---------- per-game saves (SDK bridge) ---------- */

const saveName = (gameId: string) => `save:${gameId}`;

export function readGameSave(gameId: string): unknown {
  const raw = rawGet(saveName(gameId));
  if (raw === null) return null;
  try {
    return safeJsonParse(raw, { maxBytes: MAX_SAVE_BYTES, maxDepth: 32 });
  } catch {
    return null;
  }
}

/** Forgets the saved progress of the given games. */
export function removeGameSaves(gameIds: readonly string[]): void {
  for (const id of gameIds) rawRemove(saveName(id));
}

/** Returns false when the payload exceeds 32KB or cannot be serialized. */
export function writeGameSave(gameId: string, data: unknown): boolean {
  const size = jsonByteLength(data);
  if (size === null || size > MAX_SAVE_BYTES) return false;
  return rawSet(saveName(gameId), JSON.stringify(data));
}

/* ---------- sessionStorage (per-tab admin UI state only) ---------- */

function sessionBackend(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

/** Per-tab admin UI state (filters, open panels). Same credential guard as localStorage. */
export function adminSessionSet(name: string, value: string): boolean {
  const key = ADMIN_SESSION_PREFIX + name;
  const violation = storageViolation(name, value);
  if (violation) return refuse(key, violation);
  try {
    sessionBackend()?.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function adminSessionGet(name: string): string | null {
  try {
    return sessionBackend()?.getItem(ADMIN_SESSION_PREFIX + name) ?? null;
  } catch {
    return null;
  }
}

/** Remove every sessionStorage key with the given prefix (default: admin keys). Returns the count removed. */
export function clearSessionKeys(prefix = ADMIN_SESSION_PREFIX): number {
  const ss = sessionBackend();
  if (!ss) return 0;
  const doomed: string[] = [];
  try {
    for (let i = 0; i < ss.length; i++) {
      const k = ss.key(i);
      if (k !== null && k.startsWith(prefix)) doomed.push(k);
    }
    for (const k of doomed) ss.removeItem(k);
  } catch {
    return 0;
  }
  return doomed.length;
}
