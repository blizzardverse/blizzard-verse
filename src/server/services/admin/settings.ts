import "server-only";
import { ObjectId } from "mongodb";
import { isProduction } from "@/config/env";
import { cols } from "@/server/db/collections";
import { ApiError } from "@/server/http/errors";
import type { SiteSettings } from "@/server/models/types";
import { getSiteSettings } from "@/server/services/settings";
import type { SettingsDTO } from "./dto";
import { assertCan, assertHasGrant, auditAdmin, auditChanges, type AdminActor } from "./context";
import { settingsSchema } from "./schemas";

export function toSettingsDTO(s: SiteSettings): SettingsDTO {
  return {
    ...s,
    security: {
      requireMfa: s.security.requireMfa,
      jit: { ...s.security.jit },
      autoResponse: { ...s.security.autoResponse },
      lockdown: { enabled: s.security.lockdown.enabled, reason: s.security.lockdown.reason, since: s.security.lockdown.since?.toISOString() ?? null },
    },
  };
}

/** Viewing settings needs the settings.write grant (no elevation); saving needs an active elevation. */
export async function readSettingsAdmin(ctx: AdminActor): Promise<SettingsDTO> {
  assertHasGrant(ctx, "settings.write");
  return toSettingsDTO(await getSiteSettings());
}

/**
 * Writes the settings value field by field. `security.lockdown` is NEVER written
 * here: it belongs to the security center (B), which `$set`s that path directly,
 * so a concurrent lockdown change can't be overwritten by a stale settings save.
 */
export async function writeSettingsValue(ctx: AdminActor, next: SiteSettings): Promise<void> {
  const now = new Date();
  const set: Record<string, unknown> = { updatedAt: now, updatedBy: ctx.user._id };
  for (const [k, v] of Object.entries(next) as [keyof SiteSettings, unknown][]) {
    if (k === "security") continue;
    set[`value.${k}`] = v;
  }
  set["value.security.requireMfa"] = next.security.requireMfa;
  set["value.security.jit"] = next.security.jit;
  set["value.security.autoResponse"] = next.security.autoResponse;
  await (await cols.settings()).updateOne(
    { key: "site" },
    { $set: set, $setOnInsert: { _id: new ObjectId(), key: "site", createdAt: now, createdBy: ctx.user._id } },
    { upsert: true },
  );
}

export async function saveSettings(ctx: AdminActor, raw: unknown): Promise<SettingsDTO> {
  assertCan(ctx, "settings.write");
  const input = settingsSchema.parse(raw);
  if (input.security && !input.security.requireMfa && isProduction()) {
    throw new ApiError("validation_failed", "Two-step verification is always required in production.", { "security.requireMfa": "Always required in production." });
  }
  const before = await getSiteSettings();
  const next: SiteSettings = {
    ...before,
    brandName: input.brandName,
    tagline: input.tagline,
    logoText: input.logoText,
    contactEmail: input.contactEmail,
    businessAddress: input.businessAddress,
    social: input.social,
    analytics: input.analytics,
    embedAllowlist: input.embedAllowlist,
    ads: input.ads,
    leaderboards: input.leaderboards,
    reviews: input.reviews,
    // Lockdown is owned by the security center and never changed here.
    security: input.security ? { ...before.security, requireMfa: input.security.requireMfa, jit: input.security.jit, autoResponse: input.security.autoResponse } : before.security,
  };
  await writeSettingsValue(ctx, next);
  const sec = (s: SiteSettings) => ({ requireMfa: s.security.requireMfa, jit: s.security.jit, autoResponse: s.security.autoResponse });
  await auditAdmin(ctx, "settings.update", { type: "settings", id: "site" }, {
    changed: auditChanges({ ...before, security: sec(before) }, { ...next, security: sec(next) }, [
      "brandName",
      "tagline",
      "logoText",
      "contactEmail",
      "businessAddress",
      "social",
      "analytics",
      "embedAllowlist",
      "ads",
      "leaderboards",
      "reviews",
      "security",
    ]),
    adsEnabled: next.ads.enabled,
    leaderboardsEnabled: next.leaderboards.enabled,
    requireMfa: next.security.requireMfa,
    jitMaxMinutes: next.security.jit.maxMinutes,
    jitRequireApproval: next.security.jit.requireApproval,
    revokeSessionsOnHijack: next.security.autoResponse.revokeSessionsOnHijack,
  });
  return toSettingsDTO(next);
}
