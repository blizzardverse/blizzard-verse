import { adminRoute, json } from "@/server/http/handler";
import { deleteBlock } from "@/server/services/security/admin";

type P = { id: string };

/** Unblock. */
export const DELETE = adminRoute<P>("security.manage", async (_req, ctx, { id }) => {
  await deleteBlock(ctx, id);
  return json({ ok: true });
});
