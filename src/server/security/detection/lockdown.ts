import "server-only";
import type { ObjectId } from "mongodb";
import { recordSecurityEvent } from "./engine";
import { detectionSettings, writeLockdown, type LockdownState } from "./state";

/** Current lockdown (cached ~10 s per instance). */
export async function isLockdown(): Promise<{ enabled: boolean; reason: string | null }> {
  const s = await detectionSettings();
  return { enabled: s.lockdown.enabled, reason: s.lockdown.reason };
}

export async function lockdownState(opts: { fresh?: boolean } = {}): Promise<LockdownState> {
  return (await detectionSettings(opts)).lockdown;
}

/**
 * Enable/disable lockdown. `by` = admin id, or null for automatic responses.
 * Emits `lockdown.changed` (which always raises an alert). Idempotent: no
 * event when the state doesn't change.
 */
export async function setLockdown(enabled: boolean, reason: string | null, by: ObjectId | null, opts: { ipHash?: string | null; automatic?: boolean } = {}): Promise<LockdownState> {
  const current = await lockdownState({ fresh: true });
  const cleanReason = reason ? reason.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 300) || null : null;
  if (current.enabled === enabled && (!enabled || current.reason === cleanReason)) return current;
  const next: LockdownState = enabled ? { enabled: true, reason: cleanReason, since: new Date(), by } : { enabled: false, reason: null, since: null, by: null };
  await writeLockdown(next, by);
  await recordSecurityEvent({
    type: "lockdown.changed",
    actorId: by,
    ipHash: opts.ipHash ?? null,
    meta: { enabled, automatic: opts.automatic === true },
  });
  return next;
}
