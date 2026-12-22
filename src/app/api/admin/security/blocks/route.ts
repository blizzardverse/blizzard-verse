import { adminRoute, json } from "@/server/http/handler";
import { body, query } from "@/server/services/admin/http";
import { createBlock, listBlocks } from "@/server/services/security/admin";

/** Active IP blocks (newest first). */
export const GET = adminRoute("security.manage", async (req, ctx) => json(await listBlocks(ctx, query(req))));

/** { ip | ipHash, minutes, reason } — a raw IP is hashed server-side and never stored. */
export const POST = adminRoute("security.manage", async (req, ctx) => json({ block: await createBlock(ctx, await body(req, 8 * 1024)) }, { status: 201 }));
