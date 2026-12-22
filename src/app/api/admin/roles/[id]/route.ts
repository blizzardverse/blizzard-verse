import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { deleteRole, updateRole } from "@/server/services/admin/roles";

type P = { id: string };
export const PUT = adminRoute<P>("users.manage", async (req, ctx, { id }) => json({ role: await updateRole(ctx, id, await body(req)) }));
export const DELETE = adminRoute<P>("users.manage", async (_req, ctx, { id }) => {
  await deleteRole(ctx, id);
  return json({ ok: true });
});
