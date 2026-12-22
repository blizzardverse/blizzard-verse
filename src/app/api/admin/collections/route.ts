import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { createCollection, listCollectionsAdmin } from "@/server/services/admin/collections";

export const GET = adminRoute("taxonomy.write", async (_req, ctx) => json({ items: await listCollectionsAdmin(ctx) }));
export const POST = adminRoute("taxonomy.write", async (req, ctx) => json({ collection: await createCollection(ctx, await body(req)) }, { status: 201 }));
