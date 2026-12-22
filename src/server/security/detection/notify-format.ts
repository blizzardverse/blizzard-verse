import { isIP } from "node:net";
import type { SecurityAlertDoc, SecuritySeverity } from "@/server/models/types";

/**
 * Pure formatting of alert notifications (webhook + email). Payloads are
 * built from an explicit allow-list of alert fields: rule, severity, a
 * template summary, counts, timestamps, the *hashed* IP and the actor id.
 * Free text is additionally scrubbed of anything that looks like an email
 * address, IP address, URL query or long token, as defense in depth.
 */

export interface SafeAlert {
  id: string;
  rule: string;
  severity: SecuritySeverity;
  summary: string;
  count: number;
  status: SecurityAlertDoc["status"];
  ipHash: string | null;
  actorId: string | null;
  actionsTaken: string[];
  firstSeenAt: string;
  lastSeenAt: string;
  link: string | null;
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
/** IPv6 candidates (incl. "::" compression and embedded IPv4); confirmed with net.isIP so times like 12:00:00 survive. */
const IPV6 = /(?<![0-9a-z:])[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}(?::\d{1,3}(?:\.\d{1,3}){3})?(?![0-9a-z:.])/gi;
const URL_QUERY = /(https?:\/\/[^\s?#]+)[?#][^\s]*/gi;
const BEARER = /\b(bearer|token|secret|password|key)\b\s*[:=]?\s*\S+/gi;
const LONG_TOKEN = /\b[A-Za-z0-9_-]{40,}\b/g;

export function redactText(s: string, max = 300): string {
  return s
    .replace(EMAIL, "[email]")
    .replace(URL_QUERY, "$1?[redacted]")
    .replace(BEARER, "$1 [redacted]")
    .replace(IPV6, (m) => (isIP(m) === 6 ? "[ip]" : m))
    .replace(IPV4, "[ip]")
    .replace(LONG_TOKEN, "[redacted]")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .slice(0, max);
}

const ACTION = /^[a-z_]+(:[a-z0-9_]+)?$/;

export function toSafeAlert(alert: Pick<SecurityAlertDoc, "_id" | "rule" | "severity" | "summary" | "count" | "status" | "ipHash" | "actorId" | "actionsTaken" | "firstSeenAt" | "lastSeenAt">, appUrl: string | null): SafeAlert {
  const id = alert._id.toHexString();
  let link: string | null = null;
  if (appUrl) {
    try {
      link = new URL(`/admin/security?tab=alerts&alert=${id}`, appUrl).toString();
    } catch {
      link = null;
    }
  }
  return {
    id,
    rule: /^[a-z0-9_]{1,64}$/.test(alert.rule) ? alert.rule : "unknown",
    severity: alert.severity,
    summary: redactText(alert.summary),
    count: alert.count,
    status: alert.status,
    // Already a keyed hash; shortened further for chat channels.
    ipHash: alert.ipHash ? alert.ipHash.slice(0, 12) : null,
    actorId: alert.actorId ? alert.actorId.toHexString() : null,
    actionsTaken: alert.actionsTaken.filter((a) => ACTION.test(a)).slice(0, 10),
    firstSeenAt: alert.firstSeenAt.toISOString(),
    lastSeenAt: alert.lastSeenAt.toISOString(),
    link,
  };
}

export type WebhookFormat = "slack" | "discord" | "generic";

export function webhookFormat(url: string): WebhookFormat {
  let host = "";
  let path = "";
  try {
    const u = new URL(url);
    host = u.hostname.toLowerCase();
    path = u.pathname;
  } catch {
    return "generic";
  }
  if (host === "hooks.slack.com") return "slack";
  if ((host === "discord.com" || host === "discordapp.com" || host.endsWith(".discord.com")) && path.startsWith("/api/webhooks/")) return "discord";
  return "generic";
}

const SEVERITY_COLOR: Record<SecuritySeverity, number> = { info: 0x5b8def, low: 0x4caf50, medium: 0xf5a623, high: 0xe8590c, critical: 0xd0021b };

function lines(a: SafeAlert): string[] {
  const out = [`Rule: ${a.rule}`, `Severity: ${a.severity}`, `Occurrences: ${a.count}`, `First seen: ${a.firstSeenAt}`, `Last seen: ${a.lastSeenAt}`];
  if (a.ipHash) out.push(`IP hash: ${a.ipHash}`);
  if (a.actorId) out.push(`Admin id: ${a.actorId}`);
  if (a.actionsTaken.length) out.push(`Automatic actions: ${a.actionsTaken.join(", ")}`);
  return out;
}

export function buildWebhookBody(url: string, a: SafeAlert, brand = "BlizzardVerse"): { format: WebhookFormat; body: Record<string, unknown> } {
  const format = webhookFormat(url);
  const title = `[${brand}] ${a.severity.toUpperCase()} security alert: ${a.summary}`;
  if (format === "slack") {
    const text = [title, ...lines(a), ...(a.link ? [`<${a.link}|Open in security center>`] : [])].join("\n");
    return { format, body: { text } };
  }
  if (format === "discord") {
    return {
      format,
      body: {
        username: `${brand} Security`,
        allowed_mentions: { parse: [] },
        embeds: [
          {
            title: title.slice(0, 256),
            description: lines(a).join("\n").slice(0, 2000),
            color: SEVERITY_COLOR[a.severity],
            ...(a.link ? { url: a.link } : {}),
            timestamp: a.lastSeenAt,
          },
        ],
      },
    };
  }
  return { format, body: { type: "security.alert", source: brand, alert: a } };
}

export function buildAlertEmail(a: SafeAlert, brand = "BlizzardVerse"): { subject: string; text: string } {
  const subject = `[${brand}] ${a.severity.toUpperCase()} security alert: ${a.summary}`.slice(0, 200);
  const text = [
    `A security alert was raised on ${brand}.`,
    "",
    `Summary: ${a.summary}`,
    ...lines(a),
    "",
    a.link ? `Review it in the security center: ${a.link}` : "Review it in the admin security center.",
    "",
    "This message contains no personal data: IP addresses are shown as keyed hashes only.",
  ].join("\n");
  return { subject, text };
}

export function alertSummary(title: string, count: number, windowSec: number): string {
  const win = windowSec >= 3600 ? `${Math.round(windowSec / 3600)} h` : `${Math.round(windowSec / 60)} min`;
  return count <= 1 ? title : `${title} (${count} events in ${win})`;
}
