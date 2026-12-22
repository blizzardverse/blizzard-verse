import { z } from "zod";

/**
 * manifest.json inside a game package (see games/README.md). Every field is
 * optional for third-party uploads; when present it must be valid. The seed
 * script uses `firstPartyManifestSchema`, which requires the metadata it needs.
 */

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80);
const relPath = z
  .string()
  .min(1)
  .max(255)
  .refine((p) => !p.startsWith("/") && !p.includes("\\") && !p.split("/").some((s) => s === ".." || s === "." || s === ""), "Must be a relative path");

export const manifestScoringSchema = z.object({
  enabled: z.boolean(),
  maxScore: z.number().int().min(1).max(1_000_000_000),
  maxScorePerSecond: z.number().min(0.001).max(10_000_000),
  minDurationMs: z.number().int().min(0).max(24 * 3600 * 1000),
  lowerIsBetter: z.boolean().default(false),
  replay: z.enum(["none", "2048-v1"]).default("none"),
});

export const manifestSchema = z.object({
  slug: slug.optional(),
  title: z.string().trim().min(1).max(80).optional(),
  version: z.string().trim().min(1).max(32).regex(/^[\w.+-]+$/).optional(),
  entry: relPath.optional(),
  shortDescription: z.string().trim().max(160).optional(),
  description: z.string().trim().max(5000).optional(),
  instructions: z.string().trim().max(5000).optional(),
  controls: z.array(z.object({ input: z.string().trim().min(1).max(60), action: z.string().trim().min(1).max(120) })).max(20).optional(),
  devices: z.array(z.enum(["desktop", "mobile", "tablet"])).min(1).max(3).optional(),
  orientation: z.enum(["any", "portrait", "landscape"]).optional(),
  minViewport: z.object({ width: z.number().int().min(200).max(4000), height: z.number().int().min(200).max(4000) }).optional(),
  aspectRatio: z.string().regex(/^\d{1,2}:\d{1,2}$/).optional(),
  category: slug.optional(),
  tags: z.array(slug.max(40)).max(20).optional(),
  capabilities: z.object({ restart: z.boolean(), mute: z.boolean(), save: z.boolean() }).optional(),
  scoring: manifestScoringSchema.optional(),
  achievements: z
    .array(z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/), name: z.string().trim().min(1).max(60), description: z.string().trim().max(200) }))
    .max(50)
    .optional(),
});

export type GameManifest = z.infer<typeof manifestSchema>;

export const firstPartyManifestSchema = manifestSchema.required({
  slug: true,
  title: true,
  version: true,
  shortDescription: true,
  description: true,
  instructions: true,
  controls: true,
  devices: true,
  category: true,
  tags: true,
  capabilities: true,
  scoring: true,
});

export type FirstPartyManifest = z.infer<typeof firstPartyManifestSchema>;
