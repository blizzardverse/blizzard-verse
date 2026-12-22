import { ObjectId } from "mongodb";
import { describe, expect, it } from "vitest";
import { parseDetectionEnv } from "@/server/security/detection/config";
import { alertSummary, buildAlertEmail, buildWebhookBody, redactText, toSafeAlert, webhookFormat } from "@/server/security/detection/notify-format";
import { classifyUploadError, classifyUploadErrors } from "@/server/services/security/upload-reasons";
import { blockCreateSchema, killSwitchSchema, KILL_SWITCH_PHRASE, lockdownSchema, alertActionSchema, eventsQuerySchema } from "@/server/services/security/schemas";

const actor = new ObjectId();
const alert = {
  _id: new ObjectId(),
  rule: "credential_stuffing",
  severity: "high" as const,
  summary: "Credential stuffing (12 events in 10 min) from 203.0.113.7 user alice@example.com token=abc123secret",
  count: 3,
  status: "open" as const,
  ipHash: "AbCdEfGhIjKlMnOpQrStUvWx12345678",
  actorId: actor,
  actionsTaken: ["ip_blocked:15m", "skipped:lockdown", "Evil <script>"],
  firstSeenAt: new Date("2026-01-01T00:00:00Z"),
  lastSeenAt: new Date("2026-01-01T00:05:00Z"),
};

describe("redaction", () => {
  it("scrubs emails, IPs, tokens and URL queries", () => {
    const out = redactText("mail bob@corp.io from 10.0.0.1 and 2001:db8::1 via https://x.test/p?token=s3cret bearer abcdef " + "a".repeat(50));
    expect(out).not.toMatch(/bob@corp\.io|10\.0\.0\.1|2001:db8|s3cret|abcdef|aaaaaaaaaa/);
    expect(out).toContain("[email]");
    expect(out).toContain("[ip]");
    expect(redactText("at 12:00:00 ::ffff:192.0.2.1")).toBe("at 12:00:00 [ip]");
  });

  it("safe alert carries only allow-listed, redacted fields", () => {
    const safe = toSafeAlert(alert, "https://bv.example");
    expect(Object.keys(safe).sort()).toEqual(["actionsTaken", "actorId", "count", "firstSeenAt", "id", "ipHash", "lastSeenAt", "link", "rule", "severity", "status", "summary"].sort());
    expect(safe.summary).not.toContain("203.0.113.7");
    expect(safe.summary).not.toContain("alice@example.com");
    expect(safe.summary).not.toContain("abc123secret");
    expect(safe.ipHash).toBe("AbCdEfGhIjKl");
    expect(safe.actorId).toBe(actor.toHexString());
    expect(safe.actionsTaken).toEqual(["ip_blocked:15m", "skipped:lockdown"]);
    expect(safe.link).toBe(`https://bv.example/admin/security?tab=alerts&alert=${alert._id.toHexString()}`);
  });
});

describe("webhook payloads", () => {
  const safe = toSafeAlert(alert, "https://bv.example");
  it("detects the provider", () => {
    expect(webhookFormat("https://hooks.slack.com/services/T/B/X")).toBe("slack");
    expect(webhookFormat("https://discord.com/api/webhooks/1/abc")).toBe("discord");
    expect(webhookFormat("https://discord.com/other")).toBe("generic");
    expect(webhookFormat("https://alerts.example/hook")).toBe("generic");
  });

  it.each(["https://hooks.slack.com/services/T/B/X", "https://discord.com/api/webhooks/1/abc", "https://alerts.example/hook"])("never leaks PII or raw IP (%s)", (url) => {
    const { body } = buildWebhookBody(url, safe);
    const text = JSON.stringify(body);
    expect(text).not.toContain("203.0.113.7");
    expect(text).not.toContain("alice@example.com");
    expect(text).not.toContain("abc123secret");
    expect(text).not.toContain(alert.ipHash); // full hash shortened
    expect(text).toContain("credential_stuffing");
  });

  it("discord disables mentions; generic carries a typed envelope", () => {
    const d = buildWebhookBody("https://discord.com/api/webhooks/1/abc", safe).body;
    expect(d.allowed_mentions).toEqual({ parse: [] });
    const g = buildWebhookBody("https://alerts.example/hook", safe).body;
    expect(g.type).toBe("security.alert");
  });

  it("email has no PII", () => {
    const m = buildAlertEmail(safe);
    expect(m.subject).toContain("HIGH");
    expect(m.text).not.toContain("alice@example.com");
    expect(m.text).toContain("keyed hashes");
  });

  it("summaries", () => {
    expect(alertSummary("X", 1, 600)).toBe("X");
    expect(alertSummary("X", 12, 600)).toBe("X (12 events in 10 min)");
    expect(alertSummary("X", 6, 86400)).toBe("X (6 events in 24 h)");
  });
});

describe("detection env", () => {
  it("parses independently and ignores invalid values", () => {
    const ok = parseDetectionEnv({ ALERT_WEBHOOK_URL: "https://hooks.slack.com/x", SECURITY_ALERT_EMAIL: "sec@example.com", SECURITY_EVENT_RETENTION_DAYS: "30" });
    expect(ok.errors).toEqual([]);
    expect(ok.env.SECURITY_EVENT_RETENTION_DAYS).toBe(30);
    const bad = parseDetectionEnv({ ALERT_WEBHOOK_URL: "http://insecure.example", SECURITY_ALERT_EMAIL: "nope", SECURITY_EVENT_RETENTION_DAYS: "9999" });
    expect(bad.errors.sort()).toEqual(["ALERT_WEBHOOK_URL", "SECURITY_ALERT_EMAIL", "SECURITY_EVENT_RETENTION_DAYS"]);
    expect(bad.env).toEqual({ ALERT_WEBHOOK_URL: undefined, SECURITY_ALERT_EMAIL: undefined, SECURITY_EVENT_RETENTION_DAYS: 90 });
    expect(parseDetectionEnv({ ALERT_WEBHOOK_URL: "  " }).env.ALERT_WEBHOOK_URL).toBeUndefined();
  });
});

describe("upload reason codes", () => {
  it("maps validation messages without keeping file names", () => {
    expect(classifyUploadError("../../etc/passwd: contains '..' (path traversal).")).toBe("path_traversal");
    expect(classifyUploadError("john-doe-cv.exe: file type .exe is not allowed.")).toBe("disallowed_type");
    expect(classifyUploadError("x.png: content does not look like a .png file.")).toBe("magic_mismatch");
    expect(classifyUploadError("a.js: suspicious compression ratio (possible decompression bomb).")).toBe("decompression_bomb");
    expect(classifyUploadError("Malware detected: Eicar-Test")).toBe("malware");
    expect(classifyUploadError("link: symbolic links are not allowed.")).toBe("symlink");
    expect(classifyUploadError("weird")).toBe("other");
    const r = classifyUploadErrors(["a: file type .exe is not allowed.", "../b: contains '..' (path traversal).", "a: file type .bat is not allowed."]);
    expect(r.reason).toBe("path_traversal");
    expect(r.reasons).toBe("path_traversal,disallowed_type");
    expect(JSON.stringify(r)).not.toMatch(/\.exe|\.bat|\.\.\//);
  });
});

describe("security center schemas", () => {
  it("block: exactly one of ip / ipHash, strict keys, valid IP", () => {
    expect(blockCreateSchema.safeParse({ ip: "203.0.113.9", minutes: 60, reason: "abuse" }).success).toBe(true);
    expect(blockCreateSchema.safeParse({ ip: "2001:db8::1", minutes: 60, reason: "abuse" }).success).toBe(true);
    expect(blockCreateSchema.safeParse({ ipHash: "AbCdEfGhIjKlMnOpQrStUvWx12345678", minutes: 15, reason: "abuse" }).success).toBe(true);
    expect(blockCreateSchema.safeParse({ ip: "1.2.3.4", ipHash: "AbCdEfGhIjKlMnOpQrStUvWx12345678", minutes: 15, reason: "abuse" }).success).toBe(false);
    expect(blockCreateSchema.safeParse({ minutes: 15, reason: "abuse" }).success).toBe(false);
    expect(blockCreateSchema.safeParse({ ip: "999.1.1.1", minutes: 15, reason: "abuse" }).success).toBe(false);
    expect(blockCreateSchema.safeParse({ ip: "1.2.3.4", minutes: 15, reason: "abuse", $where: "x" }).success).toBe(false);
    expect(blockCreateSchema.safeParse({ ipHash: { $ne: null }, minutes: 15, reason: "abuse" }).success).toBe(false);
  });

  it("lockdown requires a reason to enable; kill switch requires the phrase", () => {
    expect(lockdownSchema.safeParse({ enabled: true, reason: "incident 42" }).success).toBe(true);
    expect(lockdownSchema.safeParse({ enabled: true }).success).toBe(false);
    expect(lockdownSchema.safeParse({ enabled: false }).success).toBe(true);
    expect(killSwitchSchema.safeParse({ reason: "stolen laptop", confirm: KILL_SWITCH_PHRASE }).success).toBe(true);
    expect(killSwitchSchema.safeParse({ reason: "stolen laptop", confirm: "yes" }).success).toBe(false);
    expect(alertActionSchema.safeParse({ action: "resolve", extra: 1 }).success).toBe(false);
  });

  it("events query validates type / severity / window", () => {
    expect(eventsQuerySchema.parse({ type: "auth.login.failed", window: "7d" }).type).toBe("auth.login.failed");
    expect(eventsQuerySchema.parse({ type: "", severity: "" })).toMatchObject({ type: undefined, severity: undefined, window: "24h", page: 1 });
    expect(eventsQuerySchema.safeParse({ type: "$where" }).success).toBe(false);
  });
});
