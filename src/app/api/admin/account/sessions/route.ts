import { adminRoute, json } from "@/server/http/handler";
import { signOutOtherSessions } from "@/server/services/admin/users";

/** Own account: revoke every session except the current one. */
export const DELETE = adminRoute(null, async (_req, ctx) => json({ revoked: await signOutOtherSessions(ctx) }));
