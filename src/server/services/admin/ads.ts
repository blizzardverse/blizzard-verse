import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import type { AdSlotKey } from "@/server/models/types";
import { ApiError } from "@/server/http/errors";
import { monetizationConfig } from "@/config/monetization";
import { adsenseBlocker, adsenseSlotFor, ADSENSE_FORBIDDEN_SLOTS } from "@/server/services/ads/public";
import { AD_SLOT_INFO, AD_SLOT_KEYS } from "./constants";
import type { AdPlacementAdminDTO } from "./dto";
import { getSiteSettings } from "@/server/services/settings";
import { assertCan, auditAdmin, type AdminActor } from "./context";
import { adKeySchema, isImageUrl, safeHrefSchema } from "./schemas";

/**
 * Ad placement input. Compared with the original schema the AdSense publisher id is
 * no longer entered here: NEXT_PUBLIC_ADSENSE_PUBLISHER_ID always wins (a submitted
 * `client` is accepted for backward compatibility but ignored). The slot id may be left
 * empty to use the placement's NEXT_PUBLIC_ADSENSE_SLOT_* value.
 */
export const adPlacementSaveSchema = z
  .strictObject({
    name: z.string().trim().min(1, "Name is required").max(60, "Use at most 60 characters"),
    enabled: z.boolean(),
    provider: z.enum(["house", "adsense"]),
    house: z
      .strictObject({
        imageUrl: z.string().trim().max(1000).refine(isImageUrl, "Use an uploaded image URL"),
        href: safeHrefSchema,
        alt: z.string().trim().min(1, "Alt text is required").max(120, "Use at most 120 characters"),
      })
      .nullable()
      .default(null),
    adsense: z
      .strictObject({
        client: z.string().trim().max(40).optional(),
        slot: z
          .string()
          .trim()
          .refine((v) => v === "" || /^\d{6,20}$/.test(v), "Slot ids are numeric (data-ad-slot)")
          .default(""),
        format: z.enum(["auto", "rectangle", "horizontal"]).default("auto"),
      })
      .nullable()
      .default(null),
    skipAfterSeconds: z.number().int().min(0, "Use 0 or more").max(30, "At most 30 seconds").default(5),
  })
  .superRefine((v, ctx) => {
    if (v.provider === "house" && !v.house) ctx.addIssue({ code: "custom", path: ["house"], message: "House ads need an image, link and alt text" });
  });

function toAdmin(key: AdSlotKey, d: { name?: string; enabled?: boolean; provider?: "house" | "adsense"; house?: AdPlacementAdminDTO["house"]; adsense?: AdPlacementAdminDTO["adsense"]; skipAfterSeconds?: number; updatedAt?: Date } | undefined): AdPlacementAdminDTO {
  return {
    key,
    name: d?.name ?? AD_SLOT_INFO[key].label,
    enabled: d?.enabled ?? false,
    provider: d?.provider ?? "house",
    house: d?.house ?? null,
    adsense: d?.adsense ?? null,
    skipAfterSeconds: d?.skipAfterSeconds ?? 5,
    updatedAt: d?.updatedAt?.toISOString() ?? null,
  };
}

export async function listAdPlacements(ctx: AdminActor): Promise<AdPlacementAdminDTO[]> {
  assertCan(ctx, "ads.write");
  const docs = await (await cols.adPlacements()).find({}, { maxTimeMS: queryTimeout() }).limit(20).toArray();
  const byKey = new Map(docs.map((d) => [d.key, d]));
  return AD_SLOT_KEYS.map((key) => toAdmin(key, byKey.get(key)));
}

export async function saveAdPlacement(ctx: AdminActor, rawKey: string, raw: unknown): Promise<AdPlacementAdminDTO> {
  assertCan(ctx, "ads.write");
  const key: AdSlotKey = adKeySchema.parse(rawKey);
  const i = adPlacementSaveSchema.parse(raw);
  const cfg = monetizationConfig();
  const now = new Date();
  // Only keep the config for the chosen provider. The publisher id is always the env value.
  const house = i.provider === "house" ? i.house : null;
  const adsense = i.provider === "adsense" ? { client: cfg.publisherId ?? "", slot: i.adsense?.slot ?? "", format: i.adsense?.format ?? "auto" } : null;
  if (i.provider === "adsense") {
    if (ADSENSE_FORBIDDEN_SLOTS.includes(key)) throw new ApiError("validation_failed", "AdSense can't be used here.", { provider: "AdSense is not allowed next to the game viewport or its controls. Use a house ad." });
    if (i.enabled) {
      // Hard requirements only; "awaiting approval" may be pre-configured and enabled.
      if (!cfg.publisherId) throw new ApiError("validation_failed", "Configure the publisher id first.", { "adsense.slot": "Set NEXT_PUBLIC_ADSENSE_PUBLISHER_ID and redeploy before enabling AdSense." });
      if (!adsenseSlotFor({ key, adsense }, cfg)) throw new ApiError("validation_failed", "This placement has no ad unit.", { "adsense.slot": "Enter the ad unit (slot) id or set the NEXT_PUBLIC_ADSENSE_SLOT_* variable." });
    }
  }
  await (await cols.adPlacements()).updateOne(
    { key },
    {
      $set: { name: i.name, enabled: i.enabled, provider: i.provider, house, adsense, skipAfterSeconds: i.skipAfterSeconds, updatedAt: now, updatedBy: ctx.user._id },
      $setOnInsert: { _id: new ObjectId(), key, createdAt: now, createdBy: ctx.user._id },
    },
    { upsert: true },
  );
  await auditAdmin(ctx, i.enabled ? "ads.placement.update" : "ads.placement.disable", { type: "ad_placement", id: key }, {
    provider: i.provider,
    enabled: i.enabled,
    skipAfterSeconds: i.skipAfterSeconds,
    blocked: i.provider === "adsense" ? (adsenseBlocker({ key, adsense }, cfg) ?? "none").slice(0, 120) : "none",
  });
  return { key, name: i.name, enabled: i.enabled, provider: i.provider, house, adsense, skipAfterSeconds: i.skipAfterSeconds, updatedAt: now.toISOString() };
}

/** Whether the site-wide ads master switch is on (read-only for ad managers). */
export async function adsMasterEnabled(ctx: AdminActor): Promise<boolean> {
  assertCan(ctx, "ads.write");
  return (await getSiteSettings()).ads.enabled;
}
