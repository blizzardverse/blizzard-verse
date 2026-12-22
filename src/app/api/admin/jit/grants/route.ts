import { adminRoute, readJson, json } from "@/server/http/handler";
import { query } from "@/server/services/admin/http";
import { listGrants, requestElevation } from "@/server/services/admin/jit";
import { elevationRequestSchema } from "@/server/services/admin/schemas";

/** ?scope=mine|pending|active — own history, requests awaiting approval (approvers), active elevations (security.manage). */
export const GET = adminRoute(null, async (req, ctx) => json({ items: await listGrants(ctx, query(req)) }));

/** Request elevation: { permissions, reason, minutes, password, code? } — step-up re-auth required. */
export const POST = adminRoute(null, async (req, ctx) => json(await requestElevation(ctx, await readJson(req, elevationRequestSchema, 4096)), { status: 201 }));
