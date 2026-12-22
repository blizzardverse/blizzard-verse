import { adminRoute, json } from "@/server/http/handler";
import { body, optionalBody } from "@/server/services/admin/http";
import { deleteCategory, updateCategory } from "@/server/services/admin/categories";

type P = { id: string };
export const PUT = adminRoute<P>("taxonomy.write", async (req, ctx, { id }) => json({ category: await updateCategory(ctx, id, await body(req)) }));
/** Body { reassignTo } is required when games use the category. */
export const DELETE = adminRoute<P>("taxonomy.write", async (req, ctx, { id }) => json(await deleteCategory(ctx, id, await optionalBody(req))));
