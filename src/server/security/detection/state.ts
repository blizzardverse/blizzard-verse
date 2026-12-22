import "server-only";
import type { ObjectId } from "mongodb";
import { COLLECTION_NAMES } from "@/server/db/collections";
import { db, queryTimeout } from "@/server/db/client";
import { logger } from "@/server/logger";
import type { SecuritySettings } from "@/server/models/types";

/**
 * Lockdown + auto-response settings, read straight from the settings document
 * (settings.value.security) with a ~10 s per-instance cache so the request
 * pipeline can consult it on every admin mutation.
 */

export type LockdownState = SecuritySettings["lockdown"];
export type AutoResponseSettings = SecuritySettings["autoResponse"];

export interface DetectionSettings {
  lockdown: LockdownState;
  autoResponse: AutoResponseSettings;
}

export const CACHE_MS = 10_000;

/** Used when settings.security has never been saved. Lockdown-on-critical is opt-in (it blocks all admins). */
export const DEFAULT_AUTO_RESPONSE: AutoResponseSettings = { blockIps: true, revokeSessionsOnHijack: true, lockdownOnCritical: false };
const NO_LOCKDOWN: LockdownState = { enabled: false, reason: null, since: null, by: null };

const g = globalThis as unknown as { __bvSecState?: { at: number; value: DetectionSettings } };

interface StoredSettings {
  key: "site";
  value?: { security?: Partial<SecuritySettings> | null } | null;
  updatedAt?: Date;
  createdAt?: Date;
  updatedBy?: ObjectId | null;
}

async function settingsCol() {
  return (await db()).collection<StoredSettings>(COLLECTION_NAMES.settings);
}

export function normalizeSecurity(sec: Partial<SecuritySettings> | null | undefined): DetectionSettings {
  const l = sec?.lockdown;
  const a = sec?.autoResponse;
  return {
    lockdown: l && typeof l.enabled === "boolean" ? { enabled: l.enabled, reason: l.reason ?? null, since: l.since ?? null, by: l.by ?? null } : NO_LOCKDOWN,
    autoResponse: {
      blockIps: typeof a?.blockIps === "boolean" ? a.blockIps : DEFAULT_AUTO_RESPONSE.blockIps,
      revokeSessionsOnHijack: typeof a?.revokeSessionsOnHijack === "boolean" ? a.revokeSessionsOnHijack : DEFAULT_AUTO_RESPONSE.revokeSessionsOnHijack,
      lockdownOnCritical: typeof a?.lockdownOnCritical === "boolean" ? a.lockdownOnCritical : DEFAULT_AUTO_RESPONSE.lockdownOnCritical,
    },
  };
}

export async function detectionSettings(opts: { fresh?: boolean } = {}): Promise<DetectionSettings> {
  const now = Date.now();
  const hit = g.__bvSecState;
  if (!opts.fresh && hit && now - hit.at < CACHE_MS) return hit.value;
  try {
    const doc = await (await settingsCol()).findOne({ key: "site" }, { projection: { "value.security": 1 }, maxTimeMS: queryTimeout() });
    const value = normalizeSecurity(doc?.value?.security);
    g.__bvSecState = { at: now, value };
    return value;
  } catch (err) {
    logger.error("security_settings_read_failed", { error: err instanceof Error ? err.message : "unknown" });
    // Keep the last known state (a DB blip must not silently lift a lockdown).
    return hit?.value ?? { lockdown: NO_LOCKDOWN, autoResponse: DEFAULT_AUTO_RESPONSE };
  }
}

export function invalidateDetectionSettings(): void {
  g.__bvSecState = undefined;
}

/** Persist the lockdown state (only `value.security.lockdown` is touched). */
export async function writeLockdown(next: LockdownState, by: ObjectId | null): Promise<void> {
  const now = new Date();
  await (await settingsCol()).updateOne(
    { key: "site" },
    { $set: { "value.security.lockdown": next, updatedAt: now, updatedBy: by }, $setOnInsert: { key: "site", createdAt: now } },
    { upsert: true },
  );
  invalidateDetectionSettings();
}
