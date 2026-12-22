import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { homepageAction } from "@/server/services/admin/homepage";

type P = { id: string };
/** { action: publish | schedule | cancel_schedule | rollback, publishAt? } */
export const POST = adminRoute<P>("content.write", async (req, ctx, { id }) => json({ config: await homepageAction(ctx, id, await body(req)) }));
