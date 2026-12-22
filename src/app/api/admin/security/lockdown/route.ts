import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { getLockdown, updateLockdown } from "@/server/services/security/admin";

export const GET = adminRoute("security.manage", async (_req, ctx) => json({ lockdown: await getLockdown(ctx) }));

/** { enabled: true, reason } | { enabled: false, reason? } */
export const PUT = adminRoute("security.manage", async (req, ctx) => json({ lockdown: await updateLockdown(ctx, await body(req, 8 * 1024)) }));
