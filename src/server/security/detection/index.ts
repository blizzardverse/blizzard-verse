import "server-only";

/**
 * Detection & response API (contract: docs/SECURITY-CONTRACTS.md, "B → everyone").
 *
 *   recordSecurityEvent(e)  — never throws; safe to call without awaiting
 *   assertNotBlocked(ipHash) — throws ApiError("forbidden") with a generic message if blocked
 *   isLockdown()             — { enabled, reason }, cached ~10 s per instance
 *   setLockdown(...)         — used by the security center API and automatic responses
 */
export { recordSecurityEvent } from "./engine";
export { assertNotBlocked } from "@/server/security/blocklist";
export { isLockdown, setLockdown } from "./lockdown";
export type { SecurityEventInput, SecurityEventType } from "./types";
