import { describe, expect, it } from "vitest";
import { DEFAULT_ZIP_LIMITS, validateZipBuffer } from "@/server/services/packages/zip";
import { firstPartyManifestSchema } from "@/server/services/games/manifest";
import { listGameSlugs, packageGame } from "../../scripts/lib/package";

/** Every first-party game must pass the same validation as admin uploads, with a complete manifest. */
const slugs = await listGameSlugs();

describe.skipIf(slugs.length === 0)("first-party game packages", () => {
  it.each(slugs)("%s packages and validates", async (slug) => {
    const zip = await packageGame(slug);
    const pkg = await validateZipBuffer(zip, DEFAULT_ZIP_LIMITS);
    expect(pkg.entry).toBe("index.html");
    expect(pkg.files.some((f) => f.path === "bv-sdk.js")).toBe(true);
    const m = firstPartyManifestSchema.parse(pkg.manifest);
    expect(m.slug).toBe(slug);
  });
});
