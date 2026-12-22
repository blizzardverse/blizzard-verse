import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { listHomepageVersions, saveHomepageDraft } from "@/server/services/admin/homepage";

/** Version history (newest first). */
export const GET = adminRoute("content.write", async (_req, ctx) => json({ items: await listHomepageVersions(ctx) }));
/** Save the working draft: { sections, note }. */
export const PUT = adminRoute("content.write", async (req, ctx) => json({ config: await saveHomepageDraft(ctx, await body(req, 512 * 1024)) }));
