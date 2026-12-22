import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { actOnAlert, getAlertDetail } from "@/server/services/security/admin";

type P = { id: string };

/** Alert + related security events (same IP hash / admin around the alert window). */
export const GET = adminRoute<P>("security.manage", async (_req, ctx, { id }) => json(await getAlertDetail(ctx, id)));

/** { action: acknowledge | resolve | reopen, note? } */
export const PATCH = adminRoute<P>("security.manage", async (req, ctx, { id }) => json({ alert: await actOnAlert(ctx, id, await body(req, 8 * 1024)) }));
