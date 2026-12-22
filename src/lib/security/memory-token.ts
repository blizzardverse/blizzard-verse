/**
 * In-memory holder for short-lived credentials (CSRF token, score-session
 * tokens, future OAuth/API access tokens).
 *
 * - Lives only in JS memory: never written to localStorage/sessionStorage/
 *   IndexedDB/cookies (storage.ts refuses token-like keys and values anyway).
 * - Never serialized: `toJSON()` / `toString()` / Node inspect return
 *   "[redacted]"; the value sits in an ES private field, which structured
 *   clone, JSON.stringify, Object.keys and spread do not see.
 * - Expires on its own (`ttlMs` / absolute `expiresAt`).
 * - Cleared by `clearAllMemoryTokens()` (called from `logoutCleanup()`), and on
 *   `pagehide` unless created with `{ clearOnPageHide: false }` — a page kept in
 *   the back/forward cache must not resurrect a credential.
 */

const REDACTED = "[redacted]";
const registry = new Set<MemoryToken>();
let pagehideInstalled = false;

function installPagehide(): void {
  if (pagehideInstalled || typeof window === "undefined") return;
  pagehideInstalled = true;
  window.addEventListener("pagehide", () => {
    for (const t of registry) if (t.clearOnPageHide) t.clear();
  });
}

export interface MemoryTokenOptions {
  /** Purpose, for debugging only (never includes the value). */
  label: string;
  /** Clear on pagehide (default true). */
  clearOnPageHide?: boolean;
  /** Default TTL applied by set() when none is given. Default 15 minutes. */
  defaultTtlMs?: number;
}

export class MemoryToken {
  #value: string | null = null;
  #expiresAt = 0;
  readonly label: string;
  readonly clearOnPageHide: boolean;
  readonly #defaultTtlMs: number;

  constructor(opts: MemoryTokenOptions) {
    this.label = opts.label;
    this.clearOnPageHide = opts.clearOnPageHide !== false;
    this.#defaultTtlMs = opts.defaultTtlMs ?? 15 * 60_000;
    registry.add(this);
    installPagehide();
  }

  /** Store a value. `expires` is a TTL in ms, an absolute Date, or an ISO string. */
  set(value: string, expires?: number | Date | string, now = Date.now()): void {
    if (typeof value !== "string" || value === "") {
      this.clear();
      return;
    }
    let at: number;
    if (expires instanceof Date) at = expires.getTime();
    else if (typeof expires === "string") at = Date.parse(expires);
    else at = now + (expires ?? this.#defaultTtlMs);
    if (!Number.isFinite(at) || at <= now) {
      this.clear();
      return;
    }
    this.#value = value;
    this.#expiresAt = at;
  }

  /** Current value, or null if unset/expired (an expired value is wiped). */
  get(now = Date.now()): string | null {
    if (this.#value !== null && now >= this.#expiresAt) this.clear();
    return this.#value;
  }

  /** Read once and clear (single-use tokens). */
  take(now = Date.now()): string | null {
    const v = this.get(now);
    this.clear();
    return v;
  }

  has(now = Date.now()): boolean {
    return this.get(now) !== null;
  }

  clear(): void {
    this.#value = null;
    this.#expiresAt = 0;
  }

  /** Stop tracking (for components that create per-instance tokens). Clears the value. */
  dispose(): void {
    this.clear();
    registry.delete(this);
  }

  toJSON(): string {
    return REDACTED;
  }
  toString(): string {
    return REDACTED;
  }
  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return `MemoryToken(${this.label}: ${REDACTED})`;
  }
}

/** Wipe every live MemoryToken (logout, session end). */
export function clearAllMemoryTokens(): void {
  for (const t of registry) t.clear();
}

/** Number of tracked tokens (tests/diagnostics). */
export function memoryTokenCount(): number {
  return registry.size;
}
