import { adminRoute, json } from "@/server/http/handler";
import { getSecurityOverview } from "@/server/services/security/admin";

/** Counters (24 h), lockdown, auto-response settings, notification status, rule table. */
export const GET = adminRoute("security.manage", async (_req, ctx) => json(await getSecurityOverview(ctx)));
