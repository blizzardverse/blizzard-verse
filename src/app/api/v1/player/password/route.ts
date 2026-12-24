import { json, publicRoute, readJson } from "@/server/http/handler";
import { newPassword, newPasswordSchema } from "@/server/services/players";
import { NO_STORE } from "@/server/services/shared/route";

/** A new password, with the current one or with the recovery code. */
export const POST = publicRoute(async (req, meta) => json(await newPassword(await readJson(req, newPasswordSchema, 2048), meta.ipHash), { headers: NO_STORE }));
