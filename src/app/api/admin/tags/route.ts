import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { createTag, listTagsAdmin } from "@/server/services/admin/tags";

export const GET = adminRoute("taxonomy.write", async (_req, ctx) => json({ items: await listTagsAdmin(ctx) }));
export const POST = adminRoute("taxonomy.write", async (req, ctx) => json({ tag: await createTag(ctx, await body(req)) }, { status: 201 }));
