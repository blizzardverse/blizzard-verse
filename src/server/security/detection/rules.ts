import type { ObjectId } from "mongodb";
import type { SecuritySeverity } from "@/server/models/types";
import type { SecurityEventInput, SecurityEventType } from "./types";

/**
 * Detection rules: a declarative table plus pure evaluation helpers. The
 * engine (index.ts) maintains sliding-window counters per rule+subject and
 * asks `ruleMatches` whether the current state crosses the rule's threshold.
 * Nothing here touches I/O, so the whole policy is unit-testable.
 */

export type ResponseAction = "block_ip" | "revoke_sessions" | "lockdown";

/** Which identity an event is attributed to. The first available part wins. */
export type SubjectPart = "ip" | "actor" | "account" | "anon" | "server";

export interface DetectionRule {
  id: string;
  title: string;
  /** Human-readable condition (shown read-only in the security center). */
  condition: string;
  events: readonly SecurityEventType[];
  subject: readonly SubjectPart[];
  windowSec: number;
  /** Minimum number of matching events for the subject inside the window. */
  threshold: number;
  /** Optional: minimum number of distinct values of a meta field (e.g. accounts) inside the window. */
  distinct?: { field: "account"; min: number };
  /** Optional: requires recent events counted by another rule for the same subject. */
  correlate?: { rule: string; withinSec: number; min: number };
  /** Optional extra filter on the event. */
  when?: (e: SecurityEventInput) => boolean;
  severity: SecuritySeverity;
  /** Automatic responses (each still gated by settings.security.autoResponse). */
  responses: readonly ResponseAction[];
}

const MIN = 60;
const HOUR = 60 * MIN;

export const DEFAULT_SEVERITY: Record<SecurityEventType, SecuritySeverity> = {
  "auth.login.failed": "low",
  "auth.login.success": "info",
  "auth.account.locked": "medium",
  "auth.mfa.failed": "low",
  "auth.reset.requested": "info",
  "auth.password.changed": "info",
  "authz.denied": "low",
  "authn.missing": "info",
  "csrf.failed": "low",
  "ratelimit.exceeded": "low",
  "session.anomaly": "high",
  "session.revoked": "info",
  "jit.requested": "info",
  "jit.granted": "low",
  "jit.denied": "low",
  "jit.used": "info",
  "jit.revoked": "info",
  "jit.expired": "info",
  "auth.credential_stuffing": "high",
  "auth.mfa.recovery_used": "medium",
  "admin.user.created": "medium",
  "admin.role.changed": "medium",
  "admin.user.disabled": "low",
  "upload.rejected": "low",
  "score.flagged": "info",
  "ssrf.blocked": "high",
  "egress.blocked": "high",
  "input.rejected": "medium",
  "lockdown.changed": "high",
  "ip.blocked": "medium",
  "csp.violation": "info",
};

export const SEVERITY_ORDER: Record<SecuritySeverity, number> = { info: 0, low: 1, medium: 2, high: 3, critical: 4 };

export function maxSeverity(a: SecuritySeverity, b: SecuritySeverity): SecuritySeverity {
  return SEVERITY_ORDER[a] >= SEVERITY_ORDER[b] ? a : b;
}

/**
 * An egress block with no request attribution (no ip, no actor) came from the
 * server itself — e.g. a compromised dependency trying to exfiltrate — and is
 * treated as critical.
 */
export function isServerOriginEgress(e: SecurityEventInput): boolean {
  return e.type === "egress.blocked" && !e.ipHash && !e.actorId;
}

export function eventSeverity(e: SecurityEventInput): SecuritySeverity {
  const base = e.severity ?? DEFAULT_SEVERITY[e.type] ?? "info";
  return isServerOriginEgress(e) ? "critical" : base;
}

function metaString(e: SecurityEventInput, key: string): string | null {
  const v = e.meta?.[key];
  return typeof v === "string" && v.length > 0 && v.length <= 128 ? v : null;
}

/** Self-targeting admin change (the emitter sets meta.self or meta.targetUserId). */
export function isSelfTarget(e: SecurityEventInput): boolean {
  if (e.meta?.self === true) return true;
  const target = metaString(e, "targetUserId");
  return !!(target && e.actorId && target === hexId(e.actorId));
}

function hexId(id: ObjectId): string {
  return id.toHexString();
}

/** Denials that only mean "elevate first" or "lockdown active" are expected UX, not probing. */
export function isProbingDenial(e: SecurityEventInput): boolean {
  const m = e.meta ?? {};
  return m.elevation !== "required" && (m.lockdown === null || m.lockdown === undefined) && (m.mfa === null || m.mfa === undefined);
}

export const RULES: readonly DetectionRule[] = [
  {
    id: "credential_stuffing",
    title: "Credential stuffing",
    condition: "≥ 10 failed sign-ins across ≥ 5 distinct accounts from one IP in 10 min",
    events: ["auth.login.failed"],
    subject: ["ip"],
    windowSec: 10 * MIN,
    threshold: 10,
    distinct: { field: "account", min: 5 },
    severity: "high",
    responses: ["block_ip"],
  },
  {
    id: "credential_stuffing_signal",
    title: "Credential stuffing (reported by sign-in)",
    condition: "Sign-in service reports many distinct accounts tried from one IP",
    events: ["auth.credential_stuffing"],
    subject: ["ip"],
    windowSec: 10 * MIN,
    threshold: 1,
    severity: "high",
    responses: ["block_ip"],
  },
  {
    id: "brute_force_account",
    title: "Brute force on one account",
    condition: "≥ 8 failed sign-ins (or lockouts) for one account in 15 min",
    events: ["auth.login.failed", "auth.account.locked"],
    subject: ["account", "actor"],
    windowSec: 15 * MIN,
    threshold: 8,
    severity: "medium",
    responses: [],
  },
  {
    id: "mfa_failures",
    title: "Repeated MFA failures",
    condition: "≥ 5 failed MFA codes for one admin in 10 min (password already known)",
    events: ["auth.mfa.failed"],
    subject: ["actor", "ip"],
    windowSec: 10 * MIN,
    threshold: 5,
    severity: "high",
    responses: [],
  },
  {
    id: "mfa_recovery_used",
    title: "MFA recovery code used",
    condition: "Any sign-in with an MFA recovery code (always alerts)",
    events: ["auth.mfa.recovery_used"],
    subject: ["actor", "ip"],
    windowSec: HOUR,
    threshold: 1,
    severity: "medium",
    responses: [],
  },
  {
    id: "csrf_burst",
    title: "CSRF failure burst",
    condition: "≥ 10 CSRF / origin check failures from one IP in 10 min",
    events: ["csrf.failed"],
    subject: ["ip", "actor"],
    windowSec: 10 * MIN,
    threshold: 10,
    severity: "medium",
    responses: [],
  },
  {
    id: "privilege_probing",
    title: "Possible privilege probing",
    condition: "≥ 15 authorization denials for one admin (or IP) in 10 min (excluding 'elevation required' and lockdown denials)",
    events: ["authz.denied"],
    when: isProbingDenial,
    subject: ["actor", "ip"],
    windowSec: 10 * MIN,
    threshold: 15,
    severity: "medium",
    responses: [],
  },
  {
    id: "ratelimit_burst",
    title: "Rate-limit abuse",
    condition: "≥ 30 rate-limit rejections for one IP in 10 min",
    events: ["ratelimit.exceeded"],
    subject: ["ip", "actor"],
    windowSec: 10 * MIN,
    threshold: 30,
    severity: "low",
    responses: [],
  },
  {
    id: "session_anomaly",
    title: "Session hijacking suspected",
    condition: "Any session anomaly (user-agent change, reuse of a rotated token)",
    events: ["session.anomaly"],
    subject: ["actor", "ip"],
    windowSec: 10 * MIN,
    threshold: 1,
    severity: "high",
    responses: ["revoke_sessions"],
  },
  {
    id: "jit_grant_volume",
    title: "Unusual number of elevations",
    condition: "More than 5 JIT elevations granted to one admin in 24 h",
    events: ["jit.granted"],
    subject: ["actor"],
    windowSec: 24 * HOUR,
    threshold: 6,
    severity: "medium",
    responses: [],
  },
  {
    id: "jit_self_change",
    title: "Elevation used to change own account",
    condition: "Role/user change targeting oneself within 15 min of a JIT elevation",
    events: ["admin.role.changed", "admin.user.created", "admin.user.disabled"],
    subject: ["actor"],
    windowSec: 15 * MIN,
    threshold: 1,
    when: isSelfTarget,
    correlate: { rule: "jit_grant_volume", withinSec: 15 * MIN, min: 1 },
    severity: "high",
    responses: [],
  },
  {
    id: "admin_change",
    title: "Admin user or role changed",
    condition: "Any admin user creation or role change (always alerts)",
    events: ["admin.user.created", "admin.role.changed"],
    subject: ["actor", "server"],
    windowSec: 10 * MIN,
    threshold: 1,
    severity: "medium",
    responses: [],
  },
  {
    id: "upload_probing",
    title: "Malicious upload probing",
    condition: "≥ 5 rejected package uploads by one admin (or IP) in 1 h",
    events: ["upload.rejected"],
    subject: ["actor", "ip"],
    windowSec: HOUR,
    threshold: 5,
    severity: "medium",
    responses: [],
  },
  {
    id: "upload_malware",
    title: "Malware in an upload",
    condition: "Any upload rejected by the malware scanner",
    events: ["upload.rejected"],
    subject: ["actor", "ip", "server"],
    windowSec: HOUR,
    threshold: 1,
    when: (e) => e.meta?.reason === "malware",
    severity: "high",
    responses: [],
  },
  {
    id: "score_tampering",
    title: "Leaderboard tampering",
    condition: "≥ 10 flagged or rejected scores from one IP / player in 1 h",
    events: ["score.flagged"],
    subject: ["ip", "anon"],
    windowSec: HOUR,
    threshold: 10,
    severity: "low",
    responses: [],
  },
  {
    id: "ssrf_attempt",
    title: "SSRF attempt blocked",
    condition: "Any blocked server-side request to a private/disallowed address",
    events: ["ssrf.blocked"],
    subject: ["ip", "actor", "server"],
    windowSec: 10 * MIN,
    threshold: 1,
    severity: "high",
    responses: ["block_ip"],
  },
  {
    id: "egress_blocked",
    title: "Outbound request blocked",
    condition: "Any egress to a non-allowlisted host (critical when the server itself initiated it)",
    events: ["egress.blocked"],
    subject: ["ip", "actor", "server"],
    windowSec: 10 * MIN,
    threshold: 1,
    severity: "high",
    responses: ["block_ip", "lockdown"],
  },
  {
    id: "injection_probing",
    title: "Injection probing",
    condition: "≥ 5 requests with operator/injection markers from one IP in 10 min",
    events: ["input.rejected"],
    subject: ["ip", "actor"],
    windowSec: 10 * MIN,
    threshold: 5,
    severity: "high",
    responses: ["block_ip"],
  },
  {
    id: "csp_violation_spike",
    title: "CSP violation spike",
    condition: "≥ 100 CSP / Trusted Types violation reports site-wide in 10 min (possible injected script)",
    events: ["csp.violation"],
    subject: ["server"],
    windowSec: 10 * MIN,
    threshold: 100,
    severity: "medium",
    responses: [],
  },
  {
    id: "lockdown_changed",
    title: "Lockdown changed",
    condition: "Any lockdown enable/disable (always alerts)",
    events: ["lockdown.changed"],
    subject: ["actor", "server"],
    windowSec: 10 * MIN,
    threshold: 1,
    severity: "high",
    responses: [],
  },
];

/** Synthetic rule raised by the engine itself (not driven by a single event type). */
export const ADMIN_COMPROMISE_RULE = {
  id: "admin_compromise",
  title: "Admin account compromise suspected",
  condition: "≥ 2 different high-severity alerts involving one admin in 10 min",
  windowSec: 10 * MIN,
  minDistinctHighAlerts: 2,
  severity: "critical" as SecuritySeverity,
  responses: ["lockdown", "revoke_sessions"] as readonly ResponseAction[],
} as const;

export function ruleById(id: string): DetectionRule | undefined {
  return RULES.find((r) => r.id === id);
}

/** Rules interested in this event (type + optional predicate). */
export function rulesForEvent(e: SecurityEventInput, rules: readonly DetectionRule[] = RULES): DetectionRule[] {
  return rules.filter((r) => r.events.includes(e.type) && (!r.when || r.when(e)));
}

/** Subject key, e.g. "ip:<hash>", "actor:<id>", "acct:<hash>", or null when the event can't be attributed. */
export function subjectFor(rule: Pick<DetectionRule, "subject">, e: SecurityEventInput): string | null {
  for (const part of rule.subject) {
    switch (part) {
      case "ip":
        if (e.ipHash) return `ip:${e.ipHash}`;
        break;
      case "actor":
        if (e.actorId) return `actor:${hexId(e.actorId)}`;
        break;
      case "account": {
        const acct = metaString(e, "accountHash");
        if (acct) return `acct:${acct}`;
        break;
      }
      case "anon": {
        const anon = metaString(e, "anon");
        if (anon) return `anon:${anon}`;
        break;
      }
      case "server":
        return "server";
    }
  }
  return null;
}

/** Value counted for `distinct` (e.g. which account a failed sign-in targeted). */
export function distinctValue(rule: DetectionRule, e: SecurityEventInput): string | null {
  if (!rule.distinct) return null;
  return metaString(e, "accountHash") ?? (e.actorId ? hexId(e.actorId) : null);
}

export interface RuleState {
  /** Matching events for the subject inside the rule window (including this one). */
  count: number;
  /** Distinct values (when the rule has `distinct`). */
  distinct: number;
  /** Events counted by the correlated rule inside `correlate.withinSec`. */
  correlated: number;
}

export function ruleMatches(rule: DetectionRule, state: RuleState): boolean {
  if (state.count < rule.threshold) return false;
  if (rule.distinct && state.distinct < rule.distinct.min) return false;
  if (rule.correlate && state.correlated < rule.correlate.min) return false;
  return true;
}

/** Severity of an alert raised by a rule for a given event. */
export function alertSeverity(rule: DetectionRule, e: SecurityEventInput): SecuritySeverity {
  return isServerOriginEgress(e) ? "critical" : maxSeverity(rule.severity, e.severity ?? "info");
}

/**
 * Responses to run for an alert. Lockdown is reserved for critical alerts;
 * IP blocks are never applied to authenticated admins (use the kill switch /
 * session revocation for those) and need an IP to block.
 */
export function plannedResponses(rule: Pick<DetectionRule, "responses">, severity: SecuritySeverity, e: SecurityEventInput): ResponseAction[] {
  const out: ResponseAction[] = [];
  for (const r of rule.responses) {
    if (r === "block_ip" && (!e.ipHash || e.actorId)) continue;
    if (r === "lockdown" && severity !== "critical") continue;
    if (r === "revoke_sessions" && !e.actorId) continue;
    out.push(r);
  }
  return out;
}

export function isCriticalEscalation(distinctHighAlertRules: number): boolean {
  return distinctHighAlertRules >= ADMIN_COMPROMISE_RULE.minDistinctHighAlerts;
}

/** Escalating automatic IP block durations: 15 min → 1 h → 24 h (by prior auto blocks in the last 7 days). */
export const BLOCK_ESCALATION_MINUTES = [15, 60, 24 * 60] as const;
export const BLOCK_HISTORY_DAYS = 7;

export function blockDurationMinutes(priorAutoBlocks: number): number {
  const i = Math.max(0, Math.min(BLOCK_ESCALATION_MINUTES.length - 1, Math.floor(priorAutoBlocks)));
  return BLOCK_ESCALATION_MINUTES[i] ?? 15;
}

export function formatMinutes(min: number): string {
  if (min % (24 * 60) === 0) return `${min / (24 * 60)}d`;
  if (min % 60 === 0) return `${min / 60}h`;
  return `${min}m`;
}

/** Read-only rule table for the admin UI (no functions). */
export interface RuleTableRow {
  id: string;
  title: string;
  condition: string;
  events: string[];
  windowSec: number;
  threshold: number;
  distinctMin: number | null;
  severity: SecuritySeverity;
  responses: string[];
}

export function ruleTable(): RuleTableRow[] {
  const rows: RuleTableRow[] = RULES.map((r) => ({
    id: r.id,
    title: r.title,
    condition: r.condition,
    events: [...r.events],
    windowSec: r.windowSec,
    threshold: r.threshold,
    distinctMin: r.distinct?.min ?? null,
    severity: r.severity,
    responses: [...r.responses],
  }));
  rows.push({
    id: ADMIN_COMPROMISE_RULE.id,
    title: ADMIN_COMPROMISE_RULE.title,
    condition: ADMIN_COMPROMISE_RULE.condition,
    events: ["(high alerts)"],
    windowSec: ADMIN_COMPROMISE_RULE.windowSec,
    threshold: ADMIN_COMPROMISE_RULE.minDistinctHighAlerts,
    distinctMin: null,
    severity: ADMIN_COMPROMISE_RULE.severity,
    responses: [...ADMIN_COMPROMISE_RULE.responses],
  });
  return rows;
}
