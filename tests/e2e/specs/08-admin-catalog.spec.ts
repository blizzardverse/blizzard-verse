/** Journey 8: an admin creates a category with a game in it, and a collection for the public site. */
import { test, expect, jsonOf, uniqueSuffix } from "../support/fixtures";
import { storageStatePath } from "../support/creds";

test.use({ storageState: storageStatePath("owner") });

test.describe("journey 8: categories and games", () => {
  test("create a category in the UI, then a draft game in that category", async ({ page, api }) => {
    const id = uniqueSuffix();
    const categoryName = `E2E Category ${id}`;
    const title = `E2E Game ${id}`;

    await page.goto("/admin/categories");
    await page.getByRole("button", { name: "New category" }).click();
    const dialog = page.getByRole("dialog", { name: "New category" });
    await dialog.getByLabel("Name", { exact: true }).fill(categoryName);
    await expect(dialog.getByLabel("Slug", { exact: true })).toHaveValue(`e2e-category-${id}`);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("rowheader", { name: categoryName })).toBeVisible();

    await page.goto("/admin/games/new");
    const basics = page.locator("#basics");
    await basics.getByLabel("Title", { exact: true }).fill(title);
    const slug = await basics.getByLabel("Slug", { exact: true }).inputValue();
    expect(slug).toBe(`e2e-game-${id}`);
    await basics.getByLabel(/^Short description/).fill("A game created by the end-to-end suite.");
    await basics.getByLabel("Category", { exact: true }).selectOption({ label: categoryName });
    await page.getByRole("button", { name: "Create draft" }).click();
    await expect(page).toHaveURL(/\/admin\/games\/[0-9a-f]{24}\/edit$/);
    await expect(page.getByRole("region", { name: "Status", exact: true })).toContainText(/Draft/i);

    await page.goto(`/admin/games?q=${encodeURIComponent(slug)}`);
    const row = page.getByRole("row").filter({ hasText: title });
    await expect(row).toContainText(categoryName);
    await expect(row).toContainText(/Draft/i);

    await page.goto("/admin/categories");
    await expect(page.getByRole("row").filter({ hasText: categoryName })).toContainText("1");

    // Drafts are invisible to the public.
    expect((await api.get(`/api/v1/games/${slug}`)).status()).toBe(404);
  });

  test("a collection made in the admin is on the site, and gone again when it is hidden", async ({ adminApi, anonPage }) => {
    const api = await adminApi("owner");
    const id = uniqueSuffix(), slug = `e2e-shelf-${id}`, name = `E2E Shelf ${id}`;
    const found = await jsonOf<{ items: { id: string; slug: string }[] }>(await api.get("/api/admin/games?q=sky-stack"));
    const gameIds = found.items.filter((g) => g.slug === "sky-stack").map((g) => g.id);
    expect(gameIds).toHaveLength(1);
    const visitor = await anonPage();
    expect((await visitor.goto(`/collections/${slug}`))?.status()).toBe(404);

    const body = { name, slug, description: "Made for this test.", artwork: null, visible: true, gameIds };
    const made = await api.post("/api/admin/collections", body);
    expect(made.status(), await made.text()).toBe(201);
    const { collection } = await jsonOf<{ collection: { id: string } }>(made);
    expect((await visitor.goto(`/collections/${slug}`))?.status()).toBe(200);
    await expect(visitor.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(visitor.getByRole("main").getByRole("link", { name: /Sky Stack/ })).toBeVisible();

    const hidden = await api.put(`/api/admin/collections/${collection.id}`, { ...body, visible: false });
    expect(hidden.status(), await hidden.text()).toBe(200);
    expect((await visitor.goto(`/collections/${slug}`))?.status()).toBe(404);
  });

  test("server-side validation errors are shown on the form", async ({ page }) => {
    await page.goto("/admin/games/new");
    await page.getByRole("button", { name: "Create draft" }).click();
    await expect(page.getByText(/field.* need attention/)).toBeVisible();
    await expect(page.locator("#basics").getByLabel("Title", { exact: true })).toHaveAttribute("aria-invalid", "true");
  });
});
