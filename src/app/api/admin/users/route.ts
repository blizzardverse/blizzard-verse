import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { createAdminUser, listAdminUsers } from "@/server/services/admin/users";

export const GET = adminRoute("users.manage", async (_req, ctx) => json({ items: await listAdminUsers(ctx) }));
/** Returns oneTimePassword once when passwordMode=generate (never stored in plaintext or logged). */
export const POST = adminRoute("users.manage", async (req, ctx) => json(await createAdminUser(ctx, await body(req)), { status: 201 }));
