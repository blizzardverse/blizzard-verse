/** Journey 9: ZIP upload with validation result; a zip-slip archive is rejected. */
import { test, expect, jsonOf, uniqueSuffix } from "../support/fixtures";
import { storageStatePath } from "../support/creds";
import { createDraftGame } from "../support/admin";
import { distGameZip, zipSlipArchive } from "../support/zips";

test.use({ storageState: storageStatePath("owner") });

interface PackageDTO {
  id: string;
  status: string;
  active: boolean;
  errors: string[];
}

test.describe("journey 9: game packages", () => {
  test("valid package validates and activates; zip-slip package is rejected", async ({ page, adminApi }) => {
    const api = await adminApi("owner");
    const id = uniqueSuffix();
    const game = await createDraftGame(api, `E2E Upload ${id}`, `e2e-upload-${id}`);

    await page.goto(`/admin/games/${game.id}/edit`);
    const panel = page.getByRole("region", { name: "Packages" });
    const fileInput = panel.getByLabel(/^Upload ZIP/);

    await fileInput.setInputFiles({ name: "snow-tap.zip", mimeType: "application/zip", buffer: distGameZip("snow-tap") });
    await panel.getByRole("button", { name: "Upload package" }).click();
    // The page reloads its data once the package is live, so look at the history rather than the passing note.
    const newest = panel.getByRole("listitem").first();
    await expect(newest).toContainText("Active", { timeout: 60_000 });
    await expect(newest).toContainText(/v1.*scan (skipped|clean)/);
    await expect(panel.getByRole("status")).toHaveCount(0);

    await fileInput.setInputFiles({ name: "zip-slip.zip", mimeType: "application/zip", buffer: await zipSlipArchive() });
    await panel.getByRole("button", { name: "Upload package" }).click();
    const result = panel.getByRole("status");
    await expect(result).toContainText("Package rejected", { timeout: 60_000 });
    await expect(result).toContainText("not deployed");

    const list = await jsonOf<{ items: PackageDTO[] }>(await api.get(`/api/admin/games/${game.id}/package`));
    const rejected = list.items.filter((p) => p.status === "rejected");
    const ready = list.items.filter((p) => p.status === "ready");
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.errors.length).toBeGreaterThan(0);
    expect(rejected[0]?.active).toBe(false);
    expect(ready).toHaveLength(1);
    expect(ready[0]?.active).toBe(true);
  });

  test("API: non-zip uploads and junk archives are refused", async ({ adminApi }) => {
    const api = await adminApi("owner");
    const id = uniqueSuffix();
    const game = await createDraftGame(api, `E2E Junk ${id}`, `e2e-junk-${id}`);

    const notZip = await api.upload(`/api/admin/games/${game.id}/package`, { name: "game.html", mimeType: "text/html", buffer: Buffer.from("<p>hi</p>") });
    expect(notZip.status()).toBe(415);

    const junk = await api.upload(`/api/admin/games/${game.id}/package`, { name: "junk.zip", mimeType: "application/zip", buffer: Buffer.from("definitely not a zip archive") });
    expect(junk.status()).toBe(201);
    const body = await jsonOf<{ package: PackageDTO; activated: boolean }>(junk);
    expect(body.package.status).toBe("rejected");
    expect(body.activated).toBe(false);
  });
});
