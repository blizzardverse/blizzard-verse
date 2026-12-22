import type { ObjectId } from "mongodb";
import type { SecuritySeverity } from "@/server/models/types";

/**
 * Contract between the request pipeline / services (emitters) and the
 * detection engine (src/server/security/detection/index.ts). Emitters call
 * `recordSecurityEvent` and never decide on responses themselves.
 */
export type SecurityEventType =
  | "auth.login.failed"
  | "auth.login.success"
  | "auth.account.locked"
  | "auth.mfa.failed"
  | "auth.reset.requested"
  | "auth.password.changed"
  | "authz.denied" // 403 from adminRoute/requireAdminPage
  | "authn.missing" // 401 on admin API
  | "csrf.failed"
  | "ratelimit.exceeded"
  | "session.anomaly" // UA mismatch / reuse of rotated token after grace
  | "session.revoked"
  | "jit.requested"
  | "jit.granted"
  | "jit.denied"
  | "jit.used" // privileged action performed under elevation
  | "jit.revoked" // elevation ended early (dropped, revoked by security.manage, logout)
  | "jit.expired" // elevation reached its end time
  | "auth.credential_stuffing" // many distinct accounts tried from one ipHash
  | "auth.mfa.recovery_used"
  | "admin.user.created"
  | "admin.role.changed"
  | "admin.user.disabled"
  | "upload.rejected"
  | "score.flagged"
  | "ssrf.blocked"
  | "egress.blocked"
  | "input.rejected" // schema violation with operator/injection markers
  | "lockdown.changed"
  | "ip.blocked"
  | "csp.violation"; // browser CSP / Trusted Types report (stream C, /api/csp-report)

export interface SecurityEventInput {
  type: SecurityEventType;
  severity?: SecuritySeverity; // default derived from type
  ipHash?: string | null;
  actorId?: ObjectId | null;
  meta?: Record<string, string | number | boolean | null>;
}
