import "server-only";
import { redactString, redactValue } from "@/server/security/dlp";

type Level = "debug" | "info" | "warn" | "error";
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

function minLevel(): Level {
  const v = process.env.LOG_LEVEL;
  return v === "debug" || v === "info" || v === "warn" || v === "error" ? v : "info";
}

/**
 * DLP for logs: secret-like KEYS are replaced with "[redacted]" and sensitive
 * VALUES (emails, IPs, bearer tokens, JWTs, connection-string credentials,
 * AWS key ids, long hex/base64 secrets) are masked anywhere in the message or
 * metadata, recursively. Errors are reduced to name + sanitized message
 * (connection strings stripped). See src/server/security/dlp.ts.
 */
export function redactMeta(meta: Record<string, unknown>): Record<string, unknown> {
  const out = redactValue(meta);
  return out !== null && typeof out === "object" && !Array.isArray(out) ? Object.fromEntries(Object.entries(out)) : {};
}

/** Structured JSON logs (one line per entry) suitable for Vercel/Datadog/etc. */
function log(level: Level, msg: string, meta: Record<string, unknown> = {}): void {
  if (ORDER[level] < ORDER[minLevel()]) return;
  const line = JSON.stringify({ level, msg: redactString(msg), time: new Date().toISOString(), ...redactMeta(meta) });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logger = {
  debug: (m: string, meta?: Record<string, unknown>) => log("debug", m, meta),
  info: (m: string, meta?: Record<string, unknown>) => log("info", m, meta),
  warn: (m: string, meta?: Record<string, unknown>) => log("warn", m, meta),
  error: (m: string, meta?: Record<string, unknown>) => log("error", m, meta),
};
