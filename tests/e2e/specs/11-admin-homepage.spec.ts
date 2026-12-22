/**
 * Journey 11: admin edits homepage sections (rename / reorder / hide),
 * previews the draft (admins only), publishes, and the public homepage
 * reflects it. The original published layout is restored afterwards.
 */
import type { Locator, Page } from "@playwright/test";
import { test, expect, jsonOf, uniqueSuffix, type AdminApi } from "../support/fixtures";
import { storageStatePath } from "../support/creds";

test.use({ storageState: storageStatePath("owner") });
// Mutates the single site-wide homepage: never run in parallel with itself.
test.describe.configure({ mode: "serial" });

interface Section {
  id: string;
  type: string;
  title: string;
  visible: boolean;
}
interface Config {
  id: string;
  status: string;
  version: number;
  sections: Section[];
  note: string | null;
}

async function versions(api: AdminApi): Promise<Config[]> {
  const res = await api.get("/api/admin/homepage");
  expect(res.status()).toBe(200);
  return (await jsonOf<{ items: Config[] }>(res)).items;
}

/** Section headings (h1/h2) of the public homepage, in document order. */
async function headings(page: Page): Promise<string[]> {
  return (await page.getByRole("main").getByRole("heading").allInnerTexts()).map((t) => t.trim());
}

function sectionCard(page: Page, index: number): Locator {
  // The builder renders an ordered list of section cards; each shows its 1-based position first.
  return page.locator("main ol").filter({ has: page.getByRole("switch") }).locator("> li").nth(index);
}

test.describe("journey 11: homepage builder", () => {
  test("rename, reorder and hide sections; draft preview is admin-only; publish goes live", async ({ page, adminApi, anonPage }) => {
    test.setTimeout(180_000);
    const api = await adminApi("owner");
    const original = (await versions(api)).find((v) => v.status === "published");
    if (!original) throw new Error("seed should publish a homepage");
    const titles = original.sections.map((s) => s.title);
    const iTrending = original.sections.findIndex((s) => s.type === "trending");
    const iNew = original.sections.findIndex((s) => s.type === "recently_added");
    const iPicks = original.sections.findIndex((s) => s.type === "editors_picks");
    expect(original.sections[0]?.type).toBe("hero");
    expect(iTrending).toBeGreaterThan(0);
    expect(iNew).toBeGreaterThan(iTrending);
    const picksTitle = titles[iPicks] ?? "";
    const newTitle = titles[iNew] ?? "";
    const renamed = `Hot right now ${uniqueSuffix()}`;

    try {
      await page.goto("/admin/homepage");
      // Rename the trending section.
      await sectionCard(page, iTrending).getByLabel("Title", { exact: true }).fill(renamed);
      // Move "recently added" up until it sits right above the renamed section.
      for (let i = iNew; i > iTrending; i--) {
        await page.getByRole("button", { name: `Move section ${i + 1} up` }).click();
      }
      await expect(sectionCard(page, iTrending).getByLabel("Title", { exact: true })).toHaveValue(newTitle);
      await expect(sectionCard(page, iTrending + 1).getByLabel("Title", { exact: true })).toHaveValue(renamed);
      // Hide editor's picks (its index is unchanged: the moves happened above it).
      const picks = sectionCard(page, iPicks);
      await expect(picks.getByLabel("Title", { exact: true })).toHaveValue(picksTitle);
      await picks.getByRole("switch", { name: /^Visible/ }).uncheck();
      await expect(picks.getByText("Hidden", { exact: true })).toBeVisible();

      await page.getByRole("button", { name: "Save draft" }).click();
      await expect(page.getByText(/Editing draft v\d+/)).toBeVisible();
      const draft = (await versions(api)).find((v) => v.status === "draft");
      if (!draft) throw new Error("draft not saved");

      // Admin preview shows the draft …
      await page.goto(`/?preview=${draft.id}`);
      let h = await headings(page);
      expect(h).toContain(renamed);
      expect(h).not.toContain(picksTitle);
      expect(h.indexOf(newTitle)).toBeLessThan(h.indexOf(renamed));
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

      // … but anonymous visitors get the published homepage, even with ?preview=.
      const visitor = await anonPage();
      await visitor.goto(`/?preview=${draft.id}`);
      h = await headings(visitor);
      expect(h).not.toContain(renamed);
      expect(h).toContain(picksTitle);

      // Publish.
      await page.goto("/admin/homepage");
      await page.getByRole("button", { name: "Publish now" }).click();
      await expect(page.getByText(new RegExp(`Live: v${draft.version}`))).toBeVisible();

      await visitor.goto("/");
      h = await headings(visitor);
      expect(h).toContain(renamed);
      expect(h).not.toContain(picksTitle);
      expect(h.indexOf(newTitle)).toBeLessThan(h.indexOf(renamed));
      expect(await visitor.getByRole("heading", { level: 1 }).count()).toBe(1);
    } finally {
      // Restore the seeded layout as a new published version.
      const saved = await api.put("/api/admin/homepage", { sections: original.sections, note: "restored by e2e" });
      expect(saved.status(), await saved.text()).toBe(200);
      const restored = (await jsonOf<{ config: Config }>(saved)).config;
      const pub = await api.post(`/api/admin/homepage/${restored.id}`, { action: "publish" });
      expect(pub.status(), await pub.text()).toBe(200);
    }
  });
});
