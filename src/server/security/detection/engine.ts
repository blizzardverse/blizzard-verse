import "server-only";
import { ObjectId } from "mongodb";
import { after } from "next/server";
import { cols } from "@/server/db/collections";
import { logger } from "@/server/logger";
import type { SecurityEventDoc } from "@/server/models/types";
import { upsertAlert, notifyAlert, recordActions, type AlertRecord } from "./alerts";
import { redactText } from "./notify-format";
import { acquireRespondSlot, evaluateEvent, trackHighAlert, type RuleMatch } from "./policy";
import { runResponses } from "./responses";
import { ADMIN_COMPROMISE_RULE, DEFAULT_SEVERITY, SEVERITY_ORDER, eventSeverity, plannedResponses } from "./rules";
import { detectionStore } from "./store";
import type { SecurityEventInput, SecurityEventType } from "./types";

/**
 * Detection pipeline:
 *   1. persist the event (SecurityEventDoc, severity derived from type)
 *   2. update Redis sliding counters + evaluate rules (cheap, inline)
 *   3. on a match, defer alert merge / automatic responses / notifications
 *      with next/server `after()` (falls back to a detached promise outside
 *      a request scope, e.g. cron jobs and scripts)
 * Never throws.
 */

const META_MAX_KEYS = 20;
const SAFE_KEY = /^[A-Za-z][A-Za-z0-9_]{0,40}$/;

export function sanitizeMeta(meta: SecurityEventInput["meta"]): SecurityEventDoc["meta"] {
  const out: SecurityEventDoc["meta"] = {};
  if (!meta) return out;
  let n = 0;
  for (const [k, v] of Object.entries(meta)) {
    if (n >= META_MAX_KEYS) break;
    // No `$`/`.` keys (Mongo operators / paths) and no arbitrary nesting.
    if (!SAFE_KEY.test(k)) continue;
    if (typeof v === "string") out[k] = redactText(v, 200);
    else if (typeof v === "number") out[k] = Number.isFinite(v) ? v : null;
    else if (typeof v === "boolean" || v === null) out[k] = v;
    else continue;
    n++;
  }
  return out;
}

function isKnownType(t: string): t is SecurityEventType {
  return Object.prototype.hasOwnProperty.call(DEFAULT_SEVERITY, t);
}

function defer(task: () => Promise<void>): void {
  const run = async () => {
    try {
      await task();
    } catch (err) {
      logger.error("security_detection_task_failed", { error: err instanceof Error ? err.message : "unknown" });
    }
  };
  try {
    after(run);
  } catch {
    void run();
  }
}

/** Events that must not feed rules (to avoid feedback loops), but are still stored. */
function suppressRules(e: SecurityEventInput): boolean {
  // An alert webhook blocked by the egress allowlist must not raise another alert (which would be sent the same way).
  return e.type === "egress.blocked" && e.meta?.purpose === "alert-webhook";
}

export async function recordSecurityEvent(input: SecurityEventInput): Promise<void> {
  try {
    if (!input || !isKnownType(input.type)) {
      logger.warn("security_event_unknown_type", { type: String(input?.type).slice(0, 64) });
      return;
    }
    const now = new Date();
    const ipHash = typeof input.ipHash === "string" && input.ipHash.length > 0 && input.ipHash.length <= 128 ? input.ipHash : null;
    const actorId = input.actorId instanceof ObjectId ? input.actorId : null;
    const meta = sanitizeMeta(input.meta);
    const e: SecurityEventInput = { type: input.type, ipHash, actorId, meta };
    const severity = eventSeverity({ ...e, severity: input.severity });
    e.severity = severity;

    try {
      await (await cols.securityEvents()).insertOne({ _id: new ObjectId(), type: e.type, severity, ipHash, actorId, meta, createdAt: now });
    } catch (err) {
      logger.error("security_event_persist_failed", { type: e.type, error: err instanceof Error ? err.message : "unknown" });
    }
    if (severity === "high" || severity === "critical") logger.warn("security_event", { type: e.type, severity });

    if (suppressRules(e)) return;
    const matches = await evaluateEvent(detectionStore(), e, now.getTime());
    if (matches.length) defer(() => handleMatches(matches, e, now));
  } catch (err) {
    logger.error("security_event_failed", { error: err instanceof Error ? err.message : "unknown" });
  }
}

async function raise(match: Pick<RuleMatch, "subject" | "severity"> & { ruleId: string; title: string; windowSec: number; count: number }, e: SecurityEventInput, now: Date, responses: ReturnType<typeof plannedResponses>): Promise<AlertRecord> {
  const { alert } = await upsertAlert({ rule: match.ruleId, title: match.title, windowSec: match.windowSec, subject: match.subject, severity: match.severity, count: match.count }, e, now);
  if (responses.length && (await acquireRespondSlot(detectionStore(), match.ruleId, match.subject, now.getTime()))) {
    const actions = await runResponses(responses, { ruleId: match.ruleId, ruleTitle: match.title, ipHash: e.ipHash ?? null, actorId: e.actorId ?? null });
    await recordActions(alert._id, actions);
    alert.actionsTaken = [...alert.actionsTaken, ...actions].slice(-50);
  }
  await notifyAlert(alert, now);
  return alert;
}

export async function handleMatches(matches: RuleMatch[], e: SecurityEventInput, now: Date): Promise<void> {
  for (const m of matches) {
    const alert = await raise(
      { ruleId: m.rule.id, title: m.rule.title, windowSec: m.rule.windowSec, subject: m.subject, severity: m.severity, count: m.state.count },
      e,
      now,
      plannedResponses(m.rule, m.severity, e),
    );

    // Escalation: several different high alerts around one admin → critical.
    if (e.actorId && SEVERITY_ORDER[alert.severity] >= SEVERITY_ORDER.high) {
      const actorHex = e.actorId.toHexString();
      if (await trackHighAlert(detectionStore(), actorHex, m.rule.id, now.getTime())) {
        const rule = ADMIN_COMPROMISE_RULE;
        await raise(
          { ruleId: rule.id, title: rule.title, windowSec: rule.windowSec, subject: `actor:${actorHex}`, severity: rule.severity, count: 1 },
          { type: e.type, ipHash: e.ipHash ?? null, actorId: e.actorId },
          now,
          plannedResponses(rule, rule.severity, { type: e.type, ipHash: e.ipHash ?? null, actorId: e.actorId }),
        );
      }
    }
  }
}
