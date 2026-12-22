import { adminRoute, json } from "@/server/http/handler";
import { getPackage } from "@/server/services/admin/games";

type P = { id: string };
export const GET = adminRoute<P>(null, async (_req, ctx, { id }) => json({ package: await getPackage(ctx, id) }));
