/**
 * A game must start even when something gets lost on the way: nobody should have to refresh the
 * page. And F fills the screen, Esc gives the page back.
 */
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { gameFrame, gameState } from "../support/games";

const player = (page: Page) => page.locator(".player");
async function press(page: Page, slug = "sky-stack") {
  await page.goto(`/games/${slug}`);
  await page.getByRole("button", { name: /^Play/ }).first().click();
}
const playing = (page: Page) => expect(player(page)).toHaveAttribute("data-phase", "playing", { timeout: 60_000 });

test.describe("a game that loads badly starts by itself", () => {
  test("a script is missing, as it is for a moment after every update of the site", async ({ page }) => {
    let asked = 0;
    await page.route(/\/play\/_a\/js\/sky-stack-/, (r) => (asked++ === 0 ? r.fulfill({ status: 404, body: "" }) : r.continue()));
    await press(page);
    await playing(page);
    expect(asked).toBeGreaterThan(1);
  });

  test("the frame gets an error page", async ({ page }) => {
    let asked = 0;
    await page.route(/\/play\/sky-stack\/index\.html/, (r) => (asked++ === 0 ? r.fulfill({ status: 500, contentType: "text/html", body: "<h1>Error</h1>" }) : r.continue()));
    await press(page);
    await playing(page);
    expect(asked).toBeGreaterThan(1);
  });

  test("a model fails twice", async ({ page }) => {
    let asked = 0;
    await page.route(/\/play\/_a\/kits\/hop\.glb/, (r) => (asked++ < 2 ? r.abort() : r.continue()));
    await press(page, "hop-crossing");
    await playing(page);
  });

  test("when nothing helps, the player gets a button that works", async ({ page }) => {
    await page.route(/\/play\/_a\/js\/sky-stack-/, (r) => r.fulfill({ status: 404, body: "" }));
    await press(page);
    await expect(player(page).getByRole("alert")).toContainText("taking too long to load", { timeout: 60_000 });
    await page.unroute(/\/play\/_a\/js\/sky-stack-/);
    await page.getByRole("button", { name: "Try again" }).click();
    await playing(page);
  });
});

test("the start page of a game is never an old copy, and its files may be kept for a year", async ({ page, request }) => {
  const url = "/play/sky-stack/index.html";
  const res = await request.get(url);
  expect(res.headers()["cache-control"]).toBe("public, max-age=0, must-revalidate");
  const files = [...(await res.text()).matchAll(/(?:href|src)="\.\.(\/_a\/[^"]+)"/g)].map((m) => `/play${m[1]}`);
  expect(files.length).toBeGreaterThan(3);
  for (const f of files) {
    expect(f).toMatch(/-[A-Za-z0-9]{8}\.(js|css)$|\?v=[0-9a-f]{10}$/);
    const r = await page.request.get(f);
    expect(r.status(), f).toBe(200);
    expect(r.headers()["cache-control"], f).toBe("public, max-age=31536000, immutable");
  }
});

test("F fills the screen, Esc gives the page back, and only then Esc pauses", async ({ page }) => {
  await press(page);
  await playing(page);
  const frame = await gameFrame(page), phase = async () => (await gameState<{ phase: string }>(frame)).phase, full = () => page.evaluate(() => Boolean(document.fullscreenElement));
  await expect.poll(phase, { timeout: 40_000 }).toBe("play");
  await page.keyboard.press("f");
  await expect.poll(full).toBe(true);
  await expect(player(page)).toHaveAttribute("data-full", "true");
  await page.keyboard.press("Escape");
  await expect.poll(full).toBe(false);
  await expect(player(page)).toHaveAttribute("data-full", "false");
  expect(await phase()).toBe("play");
  await page.keyboard.press("Escape");
  await expect.poll(phase).toBe("pause");
  // The key also works while the page has the focus, but not while someone is typing.
  await page.locator(".player-name").click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("f");
  await expect.poll(full).toBe(true);
});
