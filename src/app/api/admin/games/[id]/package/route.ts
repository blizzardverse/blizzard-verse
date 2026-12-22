import { adminRoute, json } from "@/server/http/handler";
import { body, readUpload } from "@/server/services/admin/http";
import { activateGamePackage, listGamePackages, uploadGamePackage } from "@/server/services/admin/games";

type P = { id: string };
/** Package version history for the game. */
export const GET = adminRoute<P>(null, async (_req, ctx, { id }) => json({ items: await listGamePackages(ctx, id) }));

/** Multipart ZIP upload (field "file"). Validation failures return 200 with status "rejected" and errors[]. */
export const POST = adminRoute<P>("uploads.write", async (req, ctx, { id }) => {
  const { bytes } = await readUpload(req, ctx, "zip");
  return json(await uploadGamePackage(ctx, id, bytes), { status: 201 });
});

/** Activate a ready package version: { packageId }. */
export const PUT = adminRoute<P>("uploads.write", async (req, ctx, { id }) => json({ package: await activateGamePackage(ctx, id, await body(req)) }));
