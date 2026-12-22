import "server-only";
import { logger } from "@/server/logger";
import { redisClient } from "@/server/security/rate-limit";
import { FallbackWindowStore, MemoryWindowStore, RedisWindowStore, type WindowStore } from "./counters";

const g = globalThis as unknown as { __bvDetectionStore?: WindowStore; __bvDetectionStoreWarnAt?: number };

/** Shared detection store: Redis when configured, per-instance memory otherwise / on Redis errors. */
export function detectionStore(): WindowStore {
  if (g.__bvDetectionStore) return g.__bvDetectionStore;
  let redis = null;
  try {
    redis = redisClient();
  } catch (err) {
    logger.warn("detection_redis_unavailable", { error: err instanceof Error ? err.message : "unknown" });
  }
  g.__bvDetectionStore = new FallbackWindowStore(redis ? new RedisWindowStore(redis) : null, new MemoryWindowStore(), (op, err) => {
    // Log at most once a minute so a Redis outage doesn't flood the logs.
    const now = Date.now();
    if ((g.__bvDetectionStoreWarnAt ?? 0) + 60_000 < now) {
      g.__bvDetectionStoreWarnAt = now;
      logger.warn("detection_store_degraded", { op, error: err instanceof Error ? err.message : "unknown" });
    }
  });
  return g.__bvDetectionStore;
}

/** Test hook. */
export function setDetectionStore(store: WindowStore | undefined): void {
  g.__bvDetectionStore = store;
}
