import "server-only";
import type { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { logger } from "@/server/logger";
import { activeBlock, blockIpHash, priorAutoBlocks } from "@/server/security/blocklist";
import { revokeUserSessions } from "@/server/security/session";
import { recordSecurityEvent } from "./engine";
import { setLockdown } from "./lockdown";
import { blockDurationMinutes, formatMinutes, type ResponseAction } from "./rules";
import { detectionSettings } from "./state";

export interface ResponseContext {
  ruleId: string;
  ruleTitle: string;
  ipHash: string | null;
  actorId: ObjectId | null;
}

/** Revoke every session of a user and drop their active JIT elevations. */
export async function isolateUser(userId: ObjectId, reason: string): Promise<{ sessions: number; elevations: number }> {
  const sessions = await revokeUserSessions(userId);
  const grants = await (await cols.elevationGrants()).updateMany({ userId, status: "active" }, { $set: { status: "revoked", revokedBy: null, activeUntil: new Date() } });
  await recordSecurityEvent({ type: "session.revoked", actorId: userId, meta: { reason: reason.slice(0, 64), sessions, automatic: true } });
  return { sessions, elevations: grants.modifiedCount };
}

/**
 * Automatic responses. Each is gated by settings.security.autoResponse; when
 * disabled, "skipped:<action>" is recorded so responders see what would have run.
 */
export async function runResponses(actions: readonly ResponseAction[], ctx: ResponseContext): Promise<string[]> {
  if (!actions.length) return [];
  const { autoResponse, lockdown } = await detectionSettings({ fresh: true });
  const taken: string[] = [];
  for (const action of actions) {
    try {
      if (action === "block_ip" && ctx.ipHash) {
        if (!autoResponse.blockIps) {
          taken.push("skipped:block_ip");
          continue;
        }
        if (await activeBlock(ctx.ipHash)) continue;
        const minutes = blockDurationMinutes(await priorAutoBlocks(ctx.ipHash));
        await blockIpHash({ ipHash: ctx.ipHash, minutes, reason: `Automatic: ${ctx.ruleTitle}`, source: "auto", by: null });
        await recordSecurityEvent({ type: "ip.blocked", ipHash: ctx.ipHash, meta: { source: "auto", minutes, rule: ctx.ruleId } });
        taken.push(`ip_blocked:${formatMinutes(minutes)}`);
      } else if (action === "revoke_sessions" && ctx.actorId) {
        if (!autoResponse.revokeSessionsOnHijack) {
          taken.push("skipped:revoke_sessions");
          continue;
        }
        const r = await isolateUser(ctx.actorId, ctx.ruleId);
        taken.push(`sessions_revoked:${r.sessions}`);
        if (r.elevations) taken.push(`elevations_dropped:${r.elevations}`);
      } else if (action === "lockdown") {
        if (lockdown.enabled) continue;
        if (!autoResponse.lockdownOnCritical) {
          taken.push("skipped:lockdown");
          continue;
        }
        await setLockdown(true, `Automatic: ${ctx.ruleTitle}`, null, { automatic: true });
        taken.push("lockdown_enabled");
      }
    } catch (err) {
      logger.error("security_response_failed", { action, rule: ctx.ruleId, error: err instanceof Error ? err.message : "unknown" });
      taken.push(`failed:${action}`);
    }
  }
  return taken;
}
