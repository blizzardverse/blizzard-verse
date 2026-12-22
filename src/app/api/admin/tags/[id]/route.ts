import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { deleteTag, updateTag } from "@/server/services/admin/tags";

type P = { id: string };
export const PUT = adminRoute<P>("taxonomy.write", async (req, ctx, { id }) => json({ tag: await updateTag(ctx, id, await body(req)) }));
export const DELETE = adminRoute<P>("taxonomy.write", async (_req, ctx, { id }) => json(await deleteTag(ctx, id)));
