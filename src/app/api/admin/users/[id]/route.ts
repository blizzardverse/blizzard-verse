import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { updateAdminUser } from "@/server/services/admin/users";

type P = { id: string };
/** { action: disable | enable | role(roleId) | owner(value) | reset_password | profile(name) } */
export const PATCH = adminRoute<P>("users.manage", async (req, ctx, { id }) => json(await updateAdminUser(ctx, id, await body(req))));
