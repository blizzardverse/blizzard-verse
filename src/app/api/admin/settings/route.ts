import { adminRoute, json } from "@/server/http/handler";
import { body } from "@/server/services/admin/http";
import { readSettingsAdmin, saveSettings } from "@/server/services/admin/settings";

/** Viewing needs the settings.write role grant (checked in the service); saving needs an active settings.write elevation. */
export const GET = adminRoute(null, async (_req, ctx) => json({ settings: await readSettingsAdmin(ctx) }));
export const PUT = adminRoute("settings.write", async (req, ctx) => json({ settings: await saveSettings(ctx, await body(req)) }));
