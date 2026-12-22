import { isIP } from "node:net";
import { z } from "zod";

/** Input schemas for the security center API (bodies are strict: unknown keys rejected). */

const SEVERITIES = ["info", "low", "medium", "high", "critical"] as const;
export const severitySchema = z.enum(SEVERITIES);

const reason = (min: number) =>
  z
    .string()
    .trim()
    .min(min, `Give a reason (at least ${min} characters)`)
    .max(300, "Use at most 300 characters")
    .refine((s) => !/[\u0000-\u001f\u007f]/.test(s), "Remove control characters");

export const alertActionSchema = z.strictObject({
  action: z.enum(["acknowledge", "resolve", "reopen"]),
  note: z.string().trim().max(1000, "Use at most 1000 characters").nullable().optional(),
});
export type AlertActionInput = z.infer<typeof alertActionSchema>;

const IP_HASH = /^[A-Za-z0-9_-]{16,64}$/;

/** Block either a raw IP (hashed server-side, never stored) or a known IP hash. */
export const blockCreateSchema = z
  .strictObject({
    ip: z
      .string()
      .trim()
      .max(64)
      .refine((v) => isIP(v) !== 0, "Enter a valid IPv4 or IPv6 address")
      .optional(),
    ipHash: z.string().trim().regex(IP_HASH, "Invalid IP hash").optional(),
    minutes: z.coerce.number().int().min(5, "At least 5 minutes").max(60 * 24 * 90, "At most 90 days"),
    reason: reason(3),
  })
  .refine((v) => (v.ip ? 1 : 0) + (v.ipHash ? 1 : 0) === 1, { message: "Enter an IP address or an IP hash (exactly one)", path: ["ip"] });
export type BlockCreateInput = z.infer<typeof blockCreateSchema>;

export const lockdownSchema = z.discriminatedUnion("enabled", [
  z.strictObject({ enabled: z.literal(true), reason: reason(5) }),
  z.strictObject({ enabled: z.literal(false), reason: reason(0).optional() }),
]);
export type LockdownInput = z.infer<typeof lockdownSchema>;

export const KILL_SWITCH_PHRASE = "REVOKE ALL SESSIONS";
export const killSwitchSchema = z.strictObject({
  reason: reason(5),
  confirm: z.literal(KILL_SWITCH_PHRASE, `Type ${KILL_SWITCH_PHRASE} to confirm`),
});
export type KillSwitchInput = z.infer<typeof killSwitchSchema>;

export const EVENT_WINDOWS = { "1h": 1, "24h": 24, "7d": 24 * 7, "30d": 24 * 30 } as const;
export type EventWindow = keyof typeof EVENT_WINDOWS;

const page = z.coerce.number().int().min(1).max(500).default(1);

export const alertsQuerySchema = z.object({
  status: z.enum(["open", "acknowledged", "resolved", "active", "all"]).default("active"),
  severity: severitySchema.optional(),
  page,
});

export const eventsQuerySchema = z.object({
  type: z
    .string()
    .regex(/^[a-z]+(\.[a-z_]+){1,2}$/, "Invalid event type")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  severity: severitySchema.optional().or(z.literal("").transform(() => undefined)),
  window: z.enum(["1h", "24h", "7d", "30d"]).default("24h"),
  ipHash: z.string().regex(IP_HASH).optional().or(z.literal("").transform(() => undefined)),
  page,
});
export type EventsQuery = z.infer<typeof eventsQuerySchema>;

export const blocksQuerySchema = z.object({ page });
