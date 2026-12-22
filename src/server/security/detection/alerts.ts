import "server-only";
import { ObjectId, type Collection } from "mongodb";
import { env } from "@/config/env";
import { COLLECTION_NAMES } from "@/server/db/collections";
import { db, queryTimeout } from "@/server/db/client";
import { logger } from "@/server/logger";
import type { SecurityAlertDoc, SecuritySeverity } from "@/server/models/types";
import { egressFetch } from "@/server/security/egress";
import { sendEmail } from "@/server/services/email";
import { detectionEnv } from "./config";
import { buildAlertEmail, buildWebhookBody, toSafeAlert, alertSummary } from "./notify-format";
import { acquireNotifySlot } from "./policy";
import { SEVERITY_ORDER } from "./rules";
import { detectionStore } from "./store";
import type { SecurityEventInput } from "./types";

/**
 * Stored alert. `subject` (rule-specific attribution such as "ip:<hash>",
 * "actor:<id>", "acct:<hash>") is the dedupe key together with `rule`; the
 * extra triage fields are additive to SecurityAlertDoc.
 */
export type AlertRecord = SecurityAlertDoc & {
  subject?: string;
  acknowledgedBy?: ObjectId | null;
  acknowledgedAt?: Date | null;
  resolvedAt?: Date | null;
  note?: string | null;
};

export async function alertsCol(): Promise<Collection<AlertRecord>> {
  return (await db()).collection<AlertRecord>(COLLECTION_NAMES.securityAlerts);
}

export interface AlertTrigger {
  rule: string;
  title: string;
  windowSec: number;
  subject: string;
  severity: SecuritySeverity;
  count: number;
}

/**
 * Create the alert, or merge into the open/acknowledged alert for the same
 * rule+subject (count += 1, lastSeenAt, severity only ever rises).
 */
export async function upsertAlert(t: AlertTrigger, e: Pick<SecurityEventInput, "ipHash" | "actorId">, now: Date): Promise<{ alert: AlertRecord; created: boolean }> {
  const c = await alertsCol();
  const res = await c.findOneAndUpdate(
    { rule: t.rule, subject: t.subject, status: { $in: ["open", "acknowledged"] } },
    {
      $inc: { count: 1 },
      $set: { lastSeenAt: now, summary: alertSummary(t.title, t.count, t.windowSec) },
      $setOnInsert: {
        _id: new ObjectId(),
        rule: t.rule,
        subject: t.subject,
        severity: t.severity,
        ipHash: e.ipHash ?? null,
        actorId: e.actorId ?? null,
        firstSeenAt: now,
        status: "open",
        actionsTaken: [],
        notified: { webhook: false, email: false },
        resolvedBy: null,
      },
    },
    { upsert: true, returnDocument: "after", includeResultMetadata: true, maxTimeMS: queryTimeout() },
  );
  const alert = res.value;
  if (!alert) throw new Error("alert upsert returned no document");
  const created = !!res.lastErrorObject?.upserted;
  if (SEVERITY_ORDER[t.severity] > SEVERITY_ORDER[alert.severity]) {
    await c.updateOne({ _id: alert._id }, { $set: { severity: t.severity } });
    alert.severity = t.severity;
  }
  return { alert, created };
}

export async function recordActions(alertId: ObjectId, actions: string[]): Promise<void> {
  if (!actions.length) return;
  await (await alertsCol()).updateOne({ _id: alertId }, { $push: { actionsTaken: { $each: actions, $slice: -50 } } });
}

/**
 * Webhook + email, at most once per rule+subject per 15 minutes. Failures are
 * logged; they never affect detection or the request.
 */
export async function notifyAlert(alert: AlertRecord, now: Date): Promise<{ webhook: boolean; email: boolean; throttled: boolean }> {
  const denv = detectionEnv();
  const out = { webhook: false, email: false, throttled: false };
  if (!denv.ALERT_WEBHOOK_URL && !denv.SECURITY_ALERT_EMAIL) return out;
  const subject = alert.subject ?? `${alert.ipHash ?? ""}|${alert.actorId?.toHexString() ?? ""}`;
  if (!(await acquireNotifySlot(detectionStore(), alert.rule, subject, now.getTime()))) {
    out.throttled = true;
    return out;
  }
  let appUrl: string | null = null;
  try {
    appUrl = env().APP_URL;
  } catch {
    appUrl = null;
  }
  const safe = toSafeAlert(alert, appUrl);

  if (denv.ALERT_WEBHOOK_URL) {
    try {
      const { body } = buildWebhookBody(denv.ALERT_WEBHOOK_URL, safe);
      const res = await egressFetch(
        denv.ALERT_WEBHOOK_URL,
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
        // The webhook URL is trusted server configuration, so its host is allowed for this call only.
        { purpose: "alert-webhook", allowHosts: [new URL(denv.ALERT_WEBHOOK_URL).hostname], timeoutMs: 5_000, maxBytes: 64 * 1024, maxRedirects: 0 },
      );
      out.webhook = res.ok;
      if (!res.ok) logger.warn("security_alert_webhook_failed", { status: res.status, rule: alert.rule });
    } catch (err) {
      logger.warn("security_alert_webhook_failed", { rule: alert.rule, error: err instanceof Error ? err.message : "unknown" });
    }
  }
  if (denv.SECURITY_ALERT_EMAIL) {
    try {
      const mail = buildAlertEmail(safe);
      out.email = (await sendEmail({ to: denv.SECURITY_ALERT_EMAIL, subject: mail.subject, text: mail.text })).sent;
    } catch (err) {
      logger.warn("security_alert_email_failed", { rule: alert.rule, error: err instanceof Error ? err.message : "unknown" });
    }
  }
  if (out.webhook || out.email) {
    const set: Record<string, boolean> = {};
    if (out.webhook) set["notified.webhook"] = true;
    if (out.email) set["notified.email"] = true;
    await (await alertsCol()).updateOne({ _id: alert._id }, { $set: set });
  }
  return out;
}
