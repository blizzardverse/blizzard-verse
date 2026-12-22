import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { createRole, listRoles } from "@/server/services/admin/roles";

export const GET = adminRoute("users.manage", async (_req, ctx) => json({ items: await listRoles(ctx) }));
export const POST = adminRoute("users.manage", async (req, ctx) => json({ role: await createRole(ctx, await body(req)) }, { status: 201 }));
