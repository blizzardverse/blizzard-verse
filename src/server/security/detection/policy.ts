import { randomBytes } from "node:crypto";
import type { WindowStore } from "./counters";
import {
  ADMIN_COMPROMISE_RULE,
  RULES,
  alertSeverity,
  distinctValue,
  isCriticalEscalation,
  ruleById,
  ruleMatches,
  rulesForEvent,
  subjectFor,
  type DetectionRule,
  type RuleState,
} from "./rules";
import type { SecurityEventInput } from "./types";
import type { SecuritySeverity } from "@/server/models/types";

/**
 * Rule evaluation against a WindowStore (Redis in production, memory in tests).
 * Cheap by design: a couple of sorted-set operations per interested rule.
 */

export const KEYS = {
  counter: (rule: string, subject: string) => `bv:sec:c:${rule}:${subject}`,
  distinct: (rule: string, subject: string) => `bv:sec:d:${rule}:${subject}`,
  /** Gate for heavy work (responses); alert merging itself is cheap. */
  respond: (rule: string, subject: string) => `bv:sec:r:${rule}:${subject}`,
  notify: (rule: string, subject: string) => `bv:sec:n:${rule}:${subject}`,
  highAlerts: (actorHex: string) => `bv:sec:h:${actorHex}`,
  block: (ipHash: string) => `bv:sec:b:${ipHash}`,
} as const;

/** Max 1 notification per rule+subject per 15 minutes. */
export const NOTIFY_INTERVAL_MS = 15 * 60 * 1000;
/** Responses for the same rule+subject run at most every 60 s (blocks are idempotent anyway). */
export const RESPOND_INTERVAL_MS = 60 * 1000;

export interface RuleMatch {
  rule: DetectionRule;
  subject: string;
  state: RuleState;
  severity: SecuritySeverity;
}

function member(nowMs: number): string {
  return `${nowMs}-${randomBytes(6).toString("hex")}`;
}

/** Update counters for every rule interested in the event and return the rules whose threshold is crossed. */
export async function evaluateEvent(store: WindowStore, e: SecurityEventInput, nowMs: number, rules: readonly DetectionRule[] = RULES): Promise<RuleMatch[]> {
  const matches: RuleMatch[] = [];
  for (const rule of rulesForEvent(e, rules)) {
    const subject = subjectFor(rule, e);
    if (!subject) continue;
    const windowMs = rule.windowSec * 1000;
    const count = await store.add(KEYS.counter(rule.id, subject), member(nowMs), nowMs, windowMs);
    let distinct = 0;
    if (rule.distinct) {
      const v = distinctValue(rule, e);
      distinct = v ? await store.add(KEYS.distinct(rule.id, subject), v, nowMs, windowMs) : await store.count(KEYS.distinct(rule.id, subject), nowMs - windowMs);
    }
    let correlated = 0;
    if (rule.correlate) {
      const other = ruleById(rule.correlate.rule) ?? rules.find((r) => r.id === rule.correlate?.rule);
      const otherSubject = other ? subjectFor(other, e) : null;
      if (otherSubject) correlated = await store.count(KEYS.counter(rule.correlate.rule, otherSubject), nowMs - rule.correlate.withinSec * 1000);
    }
    const state: RuleState = { count, distinct, correlated };
    if (ruleMatches(rule, state)) matches.push({ rule, subject, state, severity: alertSeverity(rule, e) });
  }
  return matches;
}

/** True when a notification for this rule+subject may be sent now (and reserves the slot). */
export function acquireNotifySlot(store: WindowStore, rule: string, subject: string, nowMs: number): Promise<boolean> {
  return store.acquire(KEYS.notify(rule, subject), NOTIFY_INTERVAL_MS, nowMs);
}

export function acquireRespondSlot(store: WindowStore, rule: string, subject: string, nowMs: number): Promise<boolean> {
  return store.acquire(KEYS.respond(rule, subject), RESPOND_INTERVAL_MS, nowMs);
}

/**
 * Track high/critical alerts per admin; returns true when this alert pushes
 * the admin over the "≥ 2 different high alerts in 10 min" escalation.
 */
export async function trackHighAlert(store: WindowStore, actorHex: string, ruleId: string, nowMs: number): Promise<boolean> {
  if (ruleId === ADMIN_COMPROMISE_RULE.id) return false;
  const distinctRules = await store.add(KEYS.highAlerts(actorHex), ruleId, nowMs, ADMIN_COMPROMISE_RULE.windowSec * 1000);
  return isCriticalEscalation(distinctRules);
}
