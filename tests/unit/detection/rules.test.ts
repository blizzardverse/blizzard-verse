import { ObjectId } from "mongodb";
import { describe, expect, it } from "vitest";
import { MemoryWindowStore, MAX_MEMBERS } from "@/server/security/detection/counters";
import { acquireNotifySlot, acquireRespondSlot, evaluateEvent, NOTIFY_INTERVAL_MS, trackHighAlert } from "@/server/security/detection/policy";
import {
  BLOCK_ESCALATION_MINUTES,
  DEFAULT_SEVERITY,
  RULES,
  blockDurationMinutes,
  eventSeverity,
  formatMinutes,
  isProbingDenial,
  plannedResponses,
  ruleById,
  ruleMatches,
  rulesForEvent,
  ruleTable,
  subjectFor,
} from "@/server/security/detection/rules";
import type { SecurityEventInput } from "@/server/security/detection/types";

const T0 = Date.UTC(2026, 0, 1, 12, 0, 0);
const MIN = 60_000;

function rule(id: string) {
  const r = ruleById(id);
  if (!r) throw new Error(`missing rule ${id}`);
  return r;
}

async function feed(store: MemoryWindowStore, events: SecurityEventInput[], start = T0, stepMs = 1000) {
  const out = [];
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (!e) continue;
    out.push(await evaluateEvent(store, { ...e, severity: eventSeverity(e) }, start + i * stepMs));
  }
  return out;
}

describe("rule table", () => {
  it("has unique ids, valid thresholds and a default severity for every event type it uses", () => {
    const ids = RULES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of RULES) {
      expect(r.threshold).toBeGreaterThanOrEqual(1);
      expect(r.windowSec).toBeGreaterThan(0);
      for (const t of r.events) expect(DEFAULT_SEVERITY[t]).toBeDefined();
      if (r.correlate) expect(ruleById(r.correlate.rule)).toBeDefined();
    }
    expect(ruleTable().map((r) => r.id)).toContain("admin_compromise");
  });

  it("derives default severities and treats server-origin egress blocks as critical", () => {
    expect(eventSeverity({ type: "auth.login.failed" })).toBe("low");
    expect(eventSeverity({ type: "session.anomaly" })).toBe("high");
    expect(eventSeverity({ type: "auth.login.failed", severity: "medium" })).toBe("medium");
    expect(eventSeverity({ type: "egress.blocked", meta: { host: "evil.example" } })).toBe("critical");
    expect(eventSeverity({ type: "egress.blocked", ipHash: "abcdabcdabcdabcd" })).toBe("high");
  });

  it("resolves subjects by fallback order", () => {
    const actor = new ObjectId();
    expect(subjectFor(rule("credential_stuffing"), { type: "auth.login.failed", ipHash: "h1" })).toBe("ip:h1");
    expect(subjectFor(rule("credential_stuffing"), { type: "auth.login.failed" })).toBeNull();
    expect(subjectFor(rule("brute_force_account"), { type: "auth.login.failed", meta: { accountHash: "acc" } })).toBe("acct:acc");
    expect(subjectFor(rule("privilege_probing"), { type: "authz.denied", actorId: actor, ipHash: "h" })).toBe(`actor:${actor.toHexString()}`);
    expect(subjectFor(rule("score_tampering"), { type: "score.flagged", meta: { anon: "an" } })).toBe("anon:an");
    expect(subjectFor(rule("egress_blocked"), { type: "egress.blocked" })).toBe("server");
  });

  it("ruleMatches checks threshold, distinct and correlation", () => {
    const cs = rule("credential_stuffing");
    expect(ruleMatches(cs, { count: 9, distinct: 9, correlated: 0 })).toBe(false);
    expect(ruleMatches(cs, { count: 10, distinct: 4, correlated: 0 })).toBe(false);
    expect(ruleMatches(cs, { count: 10, distinct: 5, correlated: 0 })).toBe(true);
    const self = rule("jit_self_change");
    expect(ruleMatches(self, { count: 1, distinct: 0, correlated: 0 })).toBe(false);
    expect(ruleMatches(self, { count: 1, distinct: 0, correlated: 1 })).toBe(true);
  });

  it("does not count 'elevation required' or lockdown denials as privilege probing", () => {
    expect(isProbingDenial({ type: "authz.denied", meta: { elevation: "required", lockdown: null } })).toBe(false);
    expect(isProbingDenial({ type: "authz.denied", meta: { elevation: null, lockdown: "active" } })).toBe(false);
    expect(isProbingDenial({ type: "authz.denied", meta: { elevation: null, lockdown: null, mfa: null } })).toBe(true);
    expect(rulesForEvent({ type: "authz.denied", meta: { elevation: "required" } }).map((r) => r.id)).not.toContain("privilege_probing");
  });
});

describe("rule evaluation with sliding windows", () => {
  it("credential stuffing needs ≥10 failures across ≥5 accounts from one IP within 10 minutes", async () => {
    const store = new MemoryWindowStore();
    // 10 failures against only 2 accounts: brute force, not stuffing.
    const few = Array.from({ length: 10 }, (_, i) => ({ type: "auth.login.failed" as const, ipHash: "ipA", meta: { accountHash: `acc${i % 2}` } }));
    const r1 = await feed(store, few);
    expect(r1.flat().some((m) => m.rule.id === "credential_stuffing")).toBe(false);

    const store2 = new MemoryWindowStore();
    const many = Array.from({ length: 10 }, (_, i) => ({ type: "auth.login.failed" as const, ipHash: "ipB", meta: { accountHash: `acc${i}` } }));
    const r2 = await feed(store2, many);
    expect(r2.slice(0, 9).flat().some((m) => m.rule.id === "credential_stuffing")).toBe(false);
    const hit = r2[9]?.find((m) => m.rule.id === "credential_stuffing");
    expect(hit?.subject).toBe("ip:ipB");
    expect(hit?.state).toMatchObject({ count: 10, distinct: 10 });
    expect(hit?.severity).toBe("high");
  });

  it("events outside the window are not counted", async () => {
    const store = new MemoryWindowStore();
    const evs = Array.from({ length: 10 }, (_, i) => ({ type: "auth.login.failed" as const, ipHash: "ipC", meta: { accountHash: `a${i}` } }));
    // One event every 2 minutes: never more than 5 inside a 10-minute window.
    const res = await feed(store, evs, T0, 2 * MIN + 1);
    expect(res.flat().some((m) => m.rule.id === "credential_stuffing")).toBe(false);
  });

  it("brute force on one account across many IPs", async () => {
    const store = new MemoryWindowStore();
    const evs = Array.from({ length: 8 }, (_, i) => ({ type: "auth.login.failed" as const, ipHash: `ip${i}`, meta: { accountHash: "victim" } }));
    const res = await feed(store, evs);
    expect(res[7]?.map((m) => m.rule.id)).toContain("brute_force_account");
    expect(res[6]?.map((m) => m.rule.id) ?? []).not.toContain("brute_force_account");
  });

  it("session anomaly alerts on the first event and plans session revocation", async () => {
    const store = new MemoryWindowStore();
    const actor = new ObjectId();
    const e: SecurityEventInput = { type: "session.anomaly", actorId: actor, ipHash: "ipD", severity: "high" };
    const [m] = await evaluateEvent(store, e, T0);
    expect(m?.rule.id).toBe("session_anomaly");
    expect(m && plannedResponses(m.rule, m.severity, e)).toEqual(["revoke_sessions"]);
  });

  it("JIT: more than 5 grants per day, and self-change right after an elevation", async () => {
    const store = new MemoryWindowStore();
    const actor = new ObjectId();
    const grants = Array.from({ length: 6 }, () => ({ type: "jit.granted" as const, actorId: actor }));
    const res = await feed(store, grants, T0, 60 * MIN);
    expect(res[4]?.length).toBe(0);
    expect(res[5]?.map((m) => m.rule.id)).toEqual(["jit_grant_volume"]);

    const store2 = new MemoryWindowStore();
    const a2 = new ObjectId();
    // Self role change without recent elevation → only the generic admin_change alert.
    let m = await evaluateEvent(store2, { type: "admin.role.changed", actorId: a2, meta: { targetUserId: a2.toHexString() } }, T0);
    expect(m.map((x) => x.rule.id)).toEqual(["admin_change"]);
    await evaluateEvent(store2, { type: "jit.granted", actorId: a2 }, T0 + MIN);
    m = await evaluateEvent(store2, { type: "admin.role.changed", actorId: a2, meta: { targetUserId: a2.toHexString() } }, T0 + 2 * MIN);
    expect(m.map((x) => x.rule.id).sort()).toEqual(["admin_change", "jit_self_change"]);
    // Changing someone else is not "self".
    m = await evaluateEvent(store2, { type: "admin.role.changed", actorId: a2, meta: { targetUserId: new ObjectId().toHexString() } }, T0 + 3 * MIN);
    expect(m.map((x) => x.rule.id)).toEqual(["admin_change"]);
    // Elevation too long ago (> 15 min) no longer correlates.
    m = await evaluateEvent(store2, { type: "admin.role.changed", actorId: a2, meta: { self: true } }, T0 + 30 * MIN);
    expect(m.map((x) => x.rule.id)).toEqual(["admin_change"]);
  });

  it("injection / SSRF probing plan IP blocks, but never for signed-in admins", async () => {
    const store = new MemoryWindowStore();
    const evs = Array.from({ length: 5 }, () => ({ type: "input.rejected" as const, ipHash: "ipE" }));
    const res = await feed(store, evs);
    const m = res[4]?.find((x) => x.rule.id === "injection_probing");
    expect(m).toBeDefined();
    if (!m) return;
    expect(plannedResponses(m.rule, m.severity, { type: "input.rejected", ipHash: "ipE" })).toEqual(["block_ip"]);
    expect(plannedResponses(m.rule, m.severity, { type: "input.rejected", ipHash: "ipE", actorId: new ObjectId() })).toEqual([]);

    const [s] = await evaluateEvent(new MemoryWindowStore(), { type: "ssrf.blocked", ipHash: "ipF" }, T0);
    expect(s?.rule.id).toBe("ssrf_attempt");
    expect(s?.severity).toBe("high");
  });

  it("server-origin egress block is critical and plans lockdown", async () => {
    const e: SecurityEventInput = { type: "egress.blocked", meta: { host: "exfil.example", purpose: "s3" } };
    const [m] = await evaluateEvent(new MemoryWindowStore(), { ...e, severity: eventSeverity(e) }, T0);
    expect(m?.severity).toBe("critical");
    expect(m && plannedResponses(m.rule, m.severity, e)).toEqual(["lockdown"]);
    // Request-attributed egress block: high, no lockdown.
    const e2: SecurityEventInput = { type: "egress.blocked", ipHash: "ipG", meta: { host: "x.example" } };
    const [m2] = await evaluateEvent(new MemoryWindowStore(), { ...e2, severity: eventSeverity(e2) }, T0);
    expect(m2?.severity).toBe("high");
    expect(m2 && plannedResponses(m2.rule, m2.severity, e2)).toEqual(["block_ip"]);
  });

  it("upload probing and malware, score tampering, lockdown changes", async () => {
    const actor = new ObjectId();
    const ups = Array.from({ length: 5 }, () => ({ type: "upload.rejected" as const, actorId: actor, meta: { reason: "path_traversal" } }));
    const res = await feed(new MemoryWindowStore(), ups);
    expect(res[4]?.map((m) => m.rule.id)).toEqual(["upload_probing"]);
    const [mal] = await evaluateEvent(new MemoryWindowStore(), { type: "upload.rejected", actorId: actor, severity: "high", meta: { reason: "malware" } }, T0);
    expect(mal?.rule.id).toBe("upload_malware");

    const scores = Array.from({ length: 10 }, () => ({ type: "score.flagged" as const, meta: { anon: "anonX" } }));
    const sr = await feed(new MemoryWindowStore(), scores);
    expect(sr[9]?.[0]?.subject).toBe("anon:anonX");

    const [ld] = await evaluateEvent(new MemoryWindowStore(), { type: "lockdown.changed", meta: { enabled: true } }, T0);
    expect(ld?.rule.id).toBe("lockdown_changed");
  });
});

describe("escalating IP block durations", () => {
  it("15 min → 1 h → 24 h, capped", () => {
    expect(BLOCK_ESCALATION_MINUTES).toEqual([15, 60, 1440]);
    expect(blockDurationMinutes(0)).toBe(15);
    expect(blockDurationMinutes(1)).toBe(60);
    expect(blockDurationMinutes(2)).toBe(1440);
    expect(blockDurationMinutes(9)).toBe(1440);
    expect(blockDurationMinutes(-3)).toBe(15);
    expect([15, 60, 1440].map(formatMinutes)).toEqual(["15m", "1h", "1d"]);
  });
});

describe("throttling and escalation state", () => {
  it("allows one notification per rule+subject per 15 minutes", async () => {
    const store = new MemoryWindowStore();
    expect(await acquireNotifySlot(store, "credential_stuffing", "ip:a", T0)).toBe(true);
    expect(await acquireNotifySlot(store, "credential_stuffing", "ip:a", T0 + 5 * MIN)).toBe(false);
    expect(await acquireNotifySlot(store, "credential_stuffing", "ip:b", T0 + 5 * MIN)).toBe(true);
    expect(await acquireNotifySlot(store, "brute_force_account", "ip:a", T0 + 5 * MIN)).toBe(true);
    expect(await acquireNotifySlot(store, "credential_stuffing", "ip:a", T0 + NOTIFY_INTERVAL_MS - 1)).toBe(false);
    expect(await acquireNotifySlot(store, "credential_stuffing", "ip:a", T0 + NOTIFY_INTERVAL_MS)).toBe(true);
  });

  it("gates responses per minute", async () => {
    const store = new MemoryWindowStore();
    expect(await acquireRespondSlot(store, "r", "s", T0)).toBe(true);
    expect(await acquireRespondSlot(store, "r", "s", T0 + 30_000)).toBe(false);
    expect(await acquireRespondSlot(store, "r", "s", T0 + 60_000)).toBe(true);
  });

  it("escalates to critical after 2 different high alerts for one admin within 10 minutes", async () => {
    const store = new MemoryWindowStore();
    const a = new ObjectId().toHexString();
    expect(await trackHighAlert(store, a, "mfa_failures", T0)).toBe(false);
    expect(await trackHighAlert(store, a, "mfa_failures", T0 + MIN)).toBe(false); // same rule again
    expect(await trackHighAlert(store, a, "session_anomaly", T0 + 2 * MIN)).toBe(true);
    const b = new ObjectId().toHexString();
    expect(await trackHighAlert(store, b, "mfa_failures", T0)).toBe(false);
    expect(await trackHighAlert(store, b, "session_anomaly", T0 + 11 * MIN)).toBe(false); // outside window
    expect(await trackHighAlert(store, b, "admin_compromise", T0 + 12 * MIN)).toBe(false); // synthetic rule ignored
  });

  it("caps sorted-set size", async () => {
    const store = new MemoryWindowStore();
    let n = 0;
    for (let i = 0; i < MAX_MEMBERS + 50; i++) n = await store.add("k", `m${i}`, T0 + i, 3600_000);
    expect(n).toBe(MAX_MEMBERS);
  });
});
