/**
 * Zips every games/<slug> folder with a manifest.json into dist-games/<slug>.zip
 * (copying in games/_sdk/bv-sdk.js) and runs each archive through the same
 * validation the upload pipeline uses.
 */
import "./lib/env";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_ZIP_LIMITS, PackageValidationError, validateZipBuffer } from "../src/server/services/packages/zip";
import { DIST_DIR, listGameSlugs, packageGame } from "./lib/package";

async function main(): Promise<void> {
  const slugs = await listGameSlugs();
  if (slugs.length === 0) {
    console.log("No games with manifest.json found.");
    return;
  }
  await mkdir(DIST_DIR, { recursive: true });
  let failed = 0;
  for (const slug of slugs) {
    const zip = await packageGame(slug);
    try {
      const pkg = await validateZipBuffer(zip, DEFAULT_ZIP_LIMITS);
      if (pkg.manifest?.slug && pkg.manifest.slug !== slug) throw new PackageValidationError([`manifest slug "${pkg.manifest.slug}" does not match folder "${slug}"`]);
      await writeFile(join(DIST_DIR, `${slug}.zip`), zip);
      console.log(`✓ ${slug}: ${pkg.files.length} files, ${(zip.length / 1024).toFixed(1)} KiB zipped, entry ${pkg.entry}`);
    } catch (err) {
      failed++;
      const errors = err instanceof PackageValidationError ? err.errors : [err instanceof Error ? err.message : String(err)];
      console.error(`✗ ${slug}:\n  - ${errors.join("\n  - ")}`);
    }
  }
  if (failed > 0) {
    console.error(`${failed} package(s) failed validation.`);
    process.exit(1);
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
