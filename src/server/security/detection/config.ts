import "server-only";
import { z } from "zod";

/**
 * Detection-only environment. Parsed locally (env.ts is owned by stream C; a
 * request to add these variables there is in docs/SECURITY-CONTRACTS.md).
 * Invalid values are ignored (treated as unset) so a typo can never take the
 * request pipeline down; the problem is reported once in the logs.
 */
const schema = z.object({
  /** Slack / Discord / generic JSON webhook for alerts (https only). */
  ALERT_WEBHOOK_URL: z.url({ protocol: /^https$/ }).optional(),
  /** Recipient of alert emails (sent through the existing email service). */
  SECURITY_ALERT_EMAIL: z.email().optional(),
  /** Security events older than this are pruned by the security-sweep job (TTL index caps at 90 days). */
  SECURITY_EVENT_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(90),
});

export type DetectionEnv = z.infer<typeof schema>;

let cached: { env: DetectionEnv; errors: string[] } | null = null;

function blankToUndefined(v: string | undefined): string | undefined {
  return v === undefined || v.trim() === "" ? undefined : v.trim();
}

/** Parses each variable independently so one bad value doesn't disable the others. */
export function parseDetectionEnv(source: Record<string, string | undefined>): { env: DetectionEnv; errors: string[] } {
  const raw = {
    ALERT_WEBHOOK_URL: blankToUndefined(source.ALERT_WEBHOOK_URL),
    SECURITY_ALERT_EMAIL: blankToUndefined(source.SECURITY_ALERT_EMAIL),
    SECURITY_EVENT_RETENTION_DAYS: blankToUndefined(source.SECURITY_EVENT_RETENTION_DAYS),
  };
  const errors: string[] = [];
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(raw) as (keyof typeof raw)[]) {
    const field = schema.shape[key];
    const res = field.safeParse(raw[key]);
    if (res.success) out[key] = res.data;
    else {
      errors.push(key);
      out[key] = field.safeParse(undefined).data;
    }
  }
  return { env: schema.parse(out), errors };
}

export function detectionEnv(): DetectionEnv {
  if (!cached) cached = parseDetectionEnv(process.env);
  return cached.env;
}

/** Names (never values) of detection variables that failed validation. */
export function detectionEnvErrors(): string[] {
  if (!cached) cached = parseDetectionEnv(process.env);
  return cached.errors;
}

/** Test hook. */
export function resetDetectionEnvCache(): void {
  cached = null;
}
