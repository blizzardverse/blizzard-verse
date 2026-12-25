import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type Frame, type Locator, type Page } from "@playwright/test";
import { REPO_ROOT } from "./env";
import { bvMessages } from "./fixtures";

/** The games that ship with the site. `pnpm test:games` plays every one of them; the journeys use a few. */
export const GAMES = JSON.parse(readFileSync(path.join(REPO_ROOT, "src/content/games.json"), "utf8")) as { slug: string; title: string }[];
/** The sample package that `pnpm seed --sample` uploads: the way an admin's own upload looks. */
export const SAMPLE = { slug: "snow-tap", title: "Snow Tap" };

export function gameTitle(slug: string): string {
  const g = [...GAMES, SAMPLE].find((x) => x.slug === slug);
  if (!g) throw new Error(`unknown game ${slug}`);
  return g.title;
}

/** The player's iframe (rendered after pressing Play). */
export const playerFrame = (page: Page): Locator => page.locator(".player iframe");

export async function readyCount(page: Page): Promise<number> {
  return (await bvMessages(page, "ready")).filter((m) => m.fromPlayer).length;
}

/** Presses Play and waits until the game is running inside the page. */
export async function startGame(page: Page, slug?: string): Promise<Locator> {
  await page.locator(".player").getByRole("button", { name: slug ? `Play ${gameTitle(slug)}` : /^Play / }).click();
  const frame = playerFrame(page);
  await expect(frame).toBeVisible();
  await expect.poll(() => readyCount(page), { timeout: 40_000, message: `${slug ?? "game"} should post "ready"` }).toBeGreaterThan(0);
  await expect(page.locator(".player")).toHaveAttribute("data-phase", "playing", { timeout: 40_000 });
  return frame;
}

export async function openGame(page: Page, slug: string): Promise<Locator> {
  await page.goto(`/games/${slug}`);
  await expect(page.getByRole("heading", { level: 1, name: gameTitle(slug) })).toBeVisible();
  return startGame(page, slug);
}

export async function activeElementTag(page: Page): Promise<string | null> {
  return page.evaluate(() => document.activeElement?.tagName ?? null);
}

export async function gameFrame(page: Page): Promise<Frame> {
  // Without a graphics chip a game keeps the page busy for a while after its start: the same patience as above.
  const frame = await (await playerFrame(page).elementHandle({ timeout: 40_000 }))?.contentFrame();
  if (!frame) throw new Error("game iframe has no content frame");
  return frame;
}

/** State the game exposes for tests (window.__BV_TEST__). */
export async function gameState<T>(frame: Frame): Promise<T> {
  await frame.waitForFunction(() => "__BV_TEST__" in window, null, { timeout: 40_000 });
  return frame.evaluate(() => (window as unknown as { __BV_TEST__: { state: unknown } }).__BV_TEST__.state) as Promise<T>;
}
