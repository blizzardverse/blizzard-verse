import { adminRoute, json } from "@/server/http/handler";
import { revealAuditIp } from "@/server/services/admin/audit-logs";

type P = { id: string };

/** POST: decrypt one entry's client IP (audit.read under elevation; the reveal itself is audited). */
export const POST = adminRoute<P>("audit.read", async (_req, ctx, { id }) => json(await revealAuditIp(ctx, id)));
