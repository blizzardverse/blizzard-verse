import { adminRoute, readJson, json } from "@/server/http/handler";
import { decideGrant } from "@/server/services/admin/jit";
import { grantDecisionSchema } from "@/server/services/admin/schemas";

type P = { id: string };
/** { action: approve | deny | revoke, note? } — approve/deny: another admin elevated with users.manage; revoke: owner of the grant or security.manage. */
export const POST = adminRoute<P>(null, async (req, ctx, { id }) => json(await decideGrant(ctx, id, await readJson(req, grantDecisionSchema, 2048))));
