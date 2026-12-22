import type Redis from "ioredis";

/**
 * Sliding-window counters for detection rules. Each key is a sorted set of
 * members scored by timestamp: adding drops entries older than the window and
 * returns the cardinality. Using a stable member (e.g. an account hash) makes
 * the same structure count *distinct* values. Sets are capped so a flood
 * can't grow memory without bound (counts above the cap don't change any
 * decision).
 */
export interface WindowStore {
  add(key: string, member: string, nowMs: number, windowMs: number): Promise<number>;
  /** Members with score >= sinceMs. */
  count(key: string, sinceMs: number): Promise<number>;
  /** SET-NX style gate: true when acquired (no live key existed). */
  acquire(key: string, ttlMs: number, nowMs: number): Promise<boolean>;
  /** Simple string cache (used for the blocklist). */
  getFlag(key: string, nowMs: number): Promise<string | null>;
  setFlag(key: string, value: string, ttlMs: number, nowMs: number): Promise<void>;
  delete(key: string): Promise<void>;
}

export const MAX_MEMBERS = 1000;

export class MemoryWindowStore implements WindowStore {
  private sets = new Map<string, { members: Map<string, number>; expiresAt: number }>();
  private flags = new Map<string, { value: string; expiresAt: number }>();

  constructor(private readonly maxKeys = 20_000) {}

  async add(key: string, member: string, nowMs: number, windowMs: number): Promise<number> {
    let set = this.sets.get(key);
    if (!set || set.expiresAt <= nowMs) {
      set = { members: new Map(), expiresAt: nowMs + windowMs };
      this.sets.set(key, set);
    }
    const cutoff = nowMs - windowMs;
    for (const [m, t] of set.members) if (t < cutoff) set.members.delete(m);
    set.members.delete(member); // re-insert so iteration order stays oldest-first
    set.members.set(member, nowMs);
    while (set.members.size > MAX_MEMBERS) {
      const oldest = set.members.keys().next();
      if (oldest.done) break;
      set.members.delete(oldest.value);
    }
    set.expiresAt = Math.max(set.expiresAt, nowMs + windowMs);
    this.gc(nowMs);
    return set.members.size;
  }

  async count(key: string, sinceMs: number): Promise<number> {
    const set = this.sets.get(key);
    if (!set) return 0;
    let n = 0;
    for (const t of set.members.values()) if (t >= sinceMs) n++;
    return n;
  }

  async acquire(key: string, ttlMs: number, nowMs: number): Promise<boolean> {
    const cur = this.flags.get(key);
    if (cur && cur.expiresAt > nowMs) return false;
    this.flags.set(key, { value: "1", expiresAt: nowMs + ttlMs });
    this.gc(nowMs);
    return true;
  }

  async getFlag(key: string, nowMs: number): Promise<string | null> {
    const cur = this.flags.get(key);
    if (!cur) return null;
    if (cur.expiresAt <= nowMs) {
      this.flags.delete(key);
      return null;
    }
    return cur.value;
  }

  async setFlag(key: string, value: string, ttlMs: number, nowMs: number): Promise<void> {
    this.flags.set(key, { value, expiresAt: nowMs + ttlMs });
    this.gc(nowMs);
  }

  async delete(key: string): Promise<void> {
    this.sets.delete(key);
    this.flags.delete(key);
  }

  private gc(nowMs: number): void {
    if (this.sets.size > this.maxKeys) for (const [k, v] of this.sets) if (v.expiresAt <= nowMs) this.sets.delete(k);
    if (this.flags.size > this.maxKeys) for (const [k, v] of this.flags) if (v.expiresAt <= nowMs) this.flags.delete(k);
  }
}

export class RedisWindowStore implements WindowStore {
  constructor(private readonly redis: Redis) {}

  async add(key: string, member: string, nowMs: number, windowMs: number): Promise<number> {
    const res = await this.redis
      .multi()
      .zremrangebyscore(key, "-inf", `(${nowMs - windowMs}`)
      .zadd(key, nowMs, member)
      .zremrangebyrank(key, 0, -(MAX_MEMBERS + 1))
      .zcard(key)
      .pexpire(key, windowMs)
      .exec();
    if (!res) throw new Error("redis transaction aborted");
    const card = res[3];
    if (!card || card[0]) throw card?.[0] ?? new Error("redis zcard failed");
    return Number(card[1]);
  }

  async count(key: string, sinceMs: number): Promise<number> {
    return Number(await this.redis.zcount(key, sinceMs, "+inf"));
  }

  async acquire(key: string, ttlMs: number): Promise<boolean> {
    return (await this.redis.set(key, "1", "PX", ttlMs, "NX")) === "OK";
  }

  async getFlag(key: string): Promise<string | null> {
    return this.redis.get(key);
  }

  async setFlag(key: string, value: string, ttlMs: number): Promise<void> {
    await this.redis.set(key, value, "PX", Math.max(1, Math.floor(ttlMs)));
  }

  async delete(key: string): Promise<void> {
    await this.redis.del(key);
  }
}

/**
 * Redis first; if Redis is not configured or errors, degrade to the
 * per-instance memory store (detection keeps working, just not shared).
 */
export class FallbackWindowStore implements WindowStore {
  constructor(
    private readonly primary: WindowStore | null,
    private readonly fallback: WindowStore,
    private readonly onError: (op: string, err: unknown) => void,
  ) {}

  private async run<T>(op: string, fn: (s: WindowStore) => Promise<T>): Promise<T> {
    if (this.primary) {
      try {
        return await fn(this.primary);
      } catch (err) {
        this.onError(op, err);
      }
    }
    return fn(this.fallback);
  }

  add(key: string, member: string, nowMs: number, windowMs: number) {
    return this.run("add", (s) => s.add(key, member, nowMs, windowMs));
  }
  count(key: string, sinceMs: number) {
    return this.run("count", (s) => s.count(key, sinceMs));
  }
  acquire(key: string, ttlMs: number, nowMs: number) {
    return this.run("acquire", (s) => s.acquire(key, ttlMs, nowMs));
  }
  getFlag(key: string, nowMs: number) {
    return this.run("getFlag", (s) => s.getFlag(key, nowMs));
  }
  setFlag(key: string, value: string, ttlMs: number, nowMs: number) {
    return this.run("setFlag", (s) => s.setFlag(key, value, ttlMs, nowMs));
  }
  delete(key: string) {
    return this.run("delete", (s) => s.delete(key));
  }
}
