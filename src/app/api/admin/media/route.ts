import { adminRoute, json } from "@/server/http/handler";
import { query, readUpload } from "@/server/services/admin/http";
import { listMedia, uploadMedia } from "@/server/services/admin/media";

export const GET = adminRoute(null, async (req, ctx) => json(await listMedia(ctx, query(req))));
/** Multipart image upload: fields "file" and "alt" (required). */
export const POST = adminRoute(null, async (req, ctx) => {
  const { file, bytes, form } = await readUpload(req, ctx, "image");
  const alt = form.get("alt");
  const media = await uploadMedia(ctx, { bytes, filename: file.name.slice(0, 200), declaredType: file.type }, typeof alt === "string" ? alt : "");
  return json({ media }, { status: 201 });
});
