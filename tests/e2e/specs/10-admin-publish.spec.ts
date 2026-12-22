/** Journey 10: admin previews a draft game, publishes it, and it appears publicly. */
import { test, expect, jsonOf, uniqueSuffix } from "../support/fixtures";
import { storageStatePath } from "../support/creds";
import { createDraftGame, seededThumbnail } from "../support/admin";
import { distGameZip } from "../support/zips";
import { readyCount } from "../support/games";

test.use({ storageState: storageStatePath("owner") });

test.describe("journey 10: preview and publish", () => {
  test("preview in the sandbox, publish, then play it on the public site", async ({ page, adminApi, anonPage }) => {
    const api = await adminApi("owner");
    const id = uniqueSuffix();
    const title = `E2E Publish ${id}`;
    const slug = `e2e-publish-${id}`;
    const game = await createDraftGame(api, title, slug, { images: { thumbnail: await seededThumbnail(api), banner: null, icon: null } });
    const up = await api.upload(`/api/admin/games/${game.id}/package`, { name: "frost-2048.zip", mimeType: "application/zip", buffer: distGameZip("frost-2048") });
    expect(up.status()).toBe(201);
    expect(await jsonOf<{ activated: boolean }>(up)).toMatchObject({ activated: true });

    const visitor = await anonPage();
    expect((await visitor.goto(`/games/${slug}`))?.status()).toBe(404);

    // Preview (admin only) uses the same strict sandbox.
    await page.goto(`/admin/games/${game.id}/edit`);
    const status = page.getByRole("region", { name: "Status", exact: true });
    await status.getByRole("link", { name: "Preview" }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/games/${game.id}/preview$`));
    const frame = page.locator(`iframe[title="${title} (preview)"]`);
    await expect(frame).toHaveAttribute("sandbox", "allow-scripts allow-pointer-lock");
    await expect(page.frameLocator(`iframe[title="${title} (preview)"]`).locator("canvas, #game").first()).toBeVisible({ timeout: 30_000 });
    expect((await visitor.goto(`/admin/games/${game.id}/preview`))?.url()).toContain("/admin/login");

    // Publish from the editor.
    await page.getByRole("link", { name: "Back to editor" }).click();
    await status.getByRole("button", { name: "Publish now" }).click();
    await expect(status).toContainText(/Published/i);
    await expect(status.getByRole("button", { name: "Unpublish" })).toBeVisible();

    // Public: detail page, listing and playable.
    const res = await visitor.goto(`/games/${slug}`);
    expect(res?.status()).toBe(200);
    await expect(visitor.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await visitor.locator("#play").getByRole("button", { name: `Play ${title}` }).click();
    await expect.poll(() => readyCount(visitor), { timeout: 40_000 }).toBeGreaterThan(0);

    const list = await jsonOf<{ items: { slug: string }[] }>(await api.request.get(`/api/v1/games?q=${encodeURIComponent(title)}`));
    expect(list.items.map((g) => g.slug)).toContain(slug);

    // Unpublish again: it disappears.
    await status.getByRole("button", { name: "Unpublish" }).click();
    await expect(status.getByRole("button", { name: "Publish now" })).toBeVisible();
    expect((await visitor.goto(`/games/${slug}`))?.status()).toBe(404);
  });
});
