import { publicRoute, json, CSRF_HEADER } from "@/server/http/handler";
import { ApiError } from "@/server/http/errors";
import { readSession, rotateSession } from "@/server/security/session";
import { needsRotation } from "@/server/security/session-rules";
import { sessionInfo } from "@/server/services/auth";

/**
 * Current admin session (also used by the admin shell as an activity heartbeat):
 * rotates the token/CSRF when due and returns elevation state.
 */
export const GET = publicRoute(async () => {
  const ctx = await readSession();
  if (!ctx) throw new ApiError("unauthorized", "Not signed in.");
  const rotated = needsRotation(ctx.session, Date.now()) ? await rotateSession(ctx) : null;
  const headers: Record<string, string> = { "Cache-Control": "private, no-store" };
  if (rotated) headers[CSRF_HEADER] = rotated.csrfToken;
  return json(sessionInfo(ctx, rotated?.csrfToken), { headers });
});
