import { ObjectId } from "mongodb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Alert dedupe + notification throttling against a tiny in-memory stand-in
 * for the security_alerts collection (no MongoDB in unit tests).
 */
type Doc = Record<string, unknown> & { _id: ObjectId };
const docs: Doc[] = [];

function matches(d: Doc, f: Record<string, unknown>): boolean {
  return Object.entries(f).every(([k, v]) => {
    if (v && typeof v === "object" && "$in" in v) return (v.$in as unknown[]).includes(d[k]);
    if (v instanceof ObjectId) return v.equals(d[k] as ObjectId);
    return d[k] === v;
  });
}

function setPath(d: Doc, path: string, value: unknown) {
  const parts = path.split(".");
  let cur: Record<string, unknown> = d;
  for (const p of parts.slice(0, -1)) cur = cur[p] as Record<string, unknown>;
  cur[parts[parts.length - 1] as string] = value;
}

const fakeCollection = {
  async findOneAndUpdate(filter: Record<string, unknown>, update: { $inc: Record<string, number>; $set: Record<string, unknown>; $setOnInsert: Record<string, unknown> }) {
    let d = docs.find((x) => matches(x, filter));
    let upserted: ObjectId | undefined;
    if (!d) {
      d = { ...(update.$setOnInsert as Doc), count: 0 };
      upserted = d._id;
      docs.push(d);
    }
    for (const [k, v] of Object.entries(update.$inc)) d[k] = ((d[k] as number) ?? 0) + v;
    for (const [k, v] of Object.entries(update.$set)) d[k] = v;
    return { value: { ...d, actionsTaken: [...((d.actionsTaken as unknown[]) ?? [])] }, lastErrorObject: upserted ? { upserted } : { updatedExisting: true } };
  },
  async updateOne(filter: Record<string, unknown>, update: { $set?: Record<string, unknown>; $push?: Record<string, { $each: unknown[] }> }) {
    const d = docs.find((x) => matches(x, filter));
    if (!d) return;
    for (const [k, v] of Object.entries(update.$set ?? {})) setPath(d, k, v);
    for (const [k, v] of Object.entries(update.$push ?? {})) d[k] = [...((d[k] as unknown[]) ?? []), ...v.$each];
  },
};

vi.mock("@/server/db/client", () => ({ db: async () => ({ collection: () => fakeCollection }), queryTimeout: () => 1000 }));
const egress = vi.fn<(url: string, init: { body?: string }, opts: { purpose: string; allowHosts?: string[] }) => Promise<Response>>(async () => new Response("ok", { status: 200 }));
vi.mock("@/server/security/egress", () => ({ egressFetch: (url: string, init: { body?: string }, opts: { purpose: string; allowHosts?: string[] }) => egress(url, init, opts) }));
const mail = vi.fn<(m: { to: string; subject: string; text: string }) => Promise<{ sent: boolean }>>(async () => ({ sent: true }));
vi.mock("@/server/services/email", () => ({ sendEmail: (m: { to: string; subject: string; text: string }) => mail(m) }));

const { upsertAlert, notifyAlert, recordActions } = await import("@/server/security/detection/alerts");
const { MemoryWindowStore } = await import("@/server/security/detection/counters");
const { setDetectionStore } = await import("@/server/security/detection/store");
const { resetDetectionEnvCache } = await import("@/server/security/detection/config");

const T0 = new Date("2026-01-01T12:00:00Z");
const trig = (subject: string, count: number, severity: "high" | "critical" = "high") => ({ rule: "credential_stuffing", title: "Credential stuffing", windowSec: 600, subject, severity, count });

beforeEach(() => {
  docs.length = 0;
  setDetectionStore(new MemoryWindowStore());
  process.env.ALERT_WEBHOOK_URL = "https://hooks.slack.com/services/T/B/X";
  process.env.SECURITY_ALERT_EMAIL = "sec@example.com";
  resetDetectionEnvCache();
  egress.mockClear();
  mail.mockClear();
});
afterEach(() => {
  delete process.env.ALERT_WEBHOOK_URL;
  delete process.env.SECURITY_ALERT_EMAIL;
  resetDetectionEnvCache();
  setDetectionStore(undefined);
});

describe("alert dedupe", () => {
  it("merges repeated triggers for the same rule+subject while open and escalates severity", async () => {
    const a = await upsertAlert(trig("ip:x", 10), { ipHash: "x" }, T0);
    expect(a.created).toBe(true);
    const b = await upsertAlert(trig("ip:x", 11), { ipHash: "x" }, new Date(T0.getTime() + 1000));
    expect(b.created).toBe(false);
    expect(b.alert._id.equals(a.alert._id)).toBe(true);
    expect(b.alert.count).toBe(2);
    expect(b.alert.summary).toBe("Credential stuffing (11 events in 10 min)");
    const c = await upsertAlert(trig("ip:x", 12, "critical"), { ipHash: "x" }, new Date(T0.getTime() + 2000));
    expect(c.alert.severity).toBe("critical");
    expect(docs).toHaveLength(1);

    // Another subject → separate alert.
    await upsertAlert(trig("ip:y", 10), { ipHash: "y" }, T0);
    expect(docs).toHaveLength(2);

    // Resolved alerts are not reused.
    const first = docs[0];
    if (first) first.status = "resolved";
    const d = await upsertAlert(trig("ip:x", 10), { ipHash: "x" }, new Date(T0.getTime() + 5000));
    expect(d.created).toBe(true);
    expect(docs).toHaveLength(3);

    // Acknowledged alerts keep merging.
    const third = docs[2];
    if (third) third.status = "acknowledged";
    const e = await upsertAlert(trig("ip:x", 10), { ipHash: "x" }, new Date(T0.getTime() + 6000));
    expect(e.created).toBe(false);
  });

  it("records actions", async () => {
    const a = await upsertAlert(trig("ip:z", 10), { ipHash: "z" }, T0);
    await recordActions(a.alert._id, ["ip_blocked:15m"]);
    expect(docs[0]?.actionsTaken).toEqual(["ip_blocked:15m"]);
  });
});

describe("notification throttling", () => {
  it("sends webhook (with allowHosts for the configured host) and email at most once per 15 minutes per rule+subject", async () => {
    const { alert } = await upsertAlert(trig("ip:x", 10), { ipHash: "x".repeat(32), actorId: null }, T0);
    const r1 = await notifyAlert(alert, T0);
    expect(r1).toEqual({ webhook: true, email: true, throttled: false });
    expect(egress).toHaveBeenCalledTimes(1);
    const call = egress.mock.calls[0];
    expect(call?.[2].purpose).toBe("alert-webhook");
    expect(call?.[2].allowHosts).toEqual(["hooks.slack.com"]);
    expect(call?.[1].body).not.toContain("x".repeat(32));
    expect(mail).toHaveBeenCalledWith(expect.objectContaining({ to: "sec@example.com" }));
    expect(docs[0]?.notified).toEqual({ webhook: true, email: true });

    const r2 = await notifyAlert(alert, new Date(T0.getTime() + 10 * 60_000));
    expect(r2.throttled).toBe(true);
    expect(egress).toHaveBeenCalledTimes(1);

    const r3 = await notifyAlert(alert, new Date(T0.getTime() + 15 * 60_000));
    expect(r3.throttled).toBe(false);
    expect(egress).toHaveBeenCalledTimes(2);
  });

  it("does nothing when no channel is configured, and survives webhook failures", async () => {
    delete process.env.ALERT_WEBHOOK_URL;
    delete process.env.SECURITY_ALERT_EMAIL;
    resetDetectionEnvCache();
    const { alert } = await upsertAlert(trig("ip:q", 10), { ipHash: "q" }, T0);
    expect(await notifyAlert(alert, T0)).toEqual({ webhook: false, email: false, throttled: false });

    process.env.ALERT_WEBHOOK_URL = "https://alerts.example/hook";
    resetDetectionEnvCache();
    egress.mockRejectedValueOnce(new Error("blocked"));
    const { alert: a2 } = await upsertAlert(trig("ip:w", 10), { ipHash: "w" }, T0);
    expect(await notifyAlert(a2, T0)).toEqual({ webhook: false, email: false, throttled: false });
  });
});
