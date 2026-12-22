import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { killSwitch } from "@/server/services/security/admin";

/** { reason, confirm: "REVOKE ALL SESSIONS" } — revokes every admin session except the caller's. */
export const POST = adminRoute("security.manage", async (req, ctx) => json(await killSwitch(ctx, await body(req, 8 * 1024))));
