import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type Frame, type Locator, type Page } from "@playwright/test";
import { REPO_ROOT } from "./env";
import { bvMessages } from "./fixtures";

/** The 10 first-party games seeded by `pnpm seed`. */
export const GAME_SLUGS = [
  "frost-2048",
  "glacier-dash",
  "ice-serpent",
  "frost-blocks",
  "drift-rally",
  "frostbite-sweeper",
  "frostline-defense",
  "orchard-slash",
  "crystal-cascade",
  "last-light",
] as const;
export type GameSlug = (typeof GAME_SLUGS)[number];

export function gameTitle(slug: GameSlug): string {
  const m = JSON.parse(readFileSync(path.join(REPO_ROOT, "games", slug, "manifest.json"), "utf8")) as { title: string };
  return m.title;
}

/** The platform player's iframe (rendered after pressing Play). */
export function playerFrame(page: Page): Locator {
  return page.locator("#play iframe");
}

export async function readyCount(page: Page): Promise<number> {
  return (await bvMessages(page, "ready")).filter((m) => m.fromPlayer).length;
}

/** Presses the poster's Play button and waits until the game posts `ready` through the SDK. */
export async function startGame(page: Page, slug?: GameSlug): Promise<Locator> {
  const name = slug ? `Play ${gameTitle(slug)}` : /^Play /;
  await page.locator("#play").getByRole("button", { name }).click();
  const frame = playerFrame(page);
  await expect(frame).toBeVisible();
  await expect.poll(() => readyCount(page), { timeout: 40_000, message: `${slug ?? "game"} should post "ready"` }).toBeGreaterThan(0);
  return frame;
}

export async function openGame(page: Page, slug: GameSlug): Promise<Locator> {
  await page.goto(`/games/${slug}`);
  await expect(page.getByRole("heading", { level: 1, name: gameTitle(slug) })).toBeVisible();
  return startGame(page, slug);
}

export async function activeElementTag(page: Page): Promise<string | null> {
  return page.evaluate(() => document.activeElement?.tagName ?? null);
}

/** The Playwright Frame of the running game (cross-origin, sandboxed). */
export async function gameFrame(page: Page): Promise<Frame> {
  const handle = await playerFrame(page).elementHandle();
  const frame = await handle?.contentFrame();
  if (!frame) throw new Error("game iframe has no content frame");
  return frame;
}

/** Read the game's own test hook state (games expose window.__BV_TEST__). */
export async function gameState<T>(frame: Frame): Promise<T> {
  return frame.evaluate(() => (window as unknown as { __BV_TEST__: { state: unknown } }).__BV_TEST__.state) as Promise<T>;
}

/** Dismisses the "rotate your device" hint if the player shows it (touch devices). */
export async function dismissOrientationHint(page: Page): Promise<void> {
  const btn = page.locator("#play").getByRole("button", { name: "Play anyway" });
  if (await btn.isVisible()) await btn.click();
}

/** Opens a game page's tab ("Reviews", "Leaderboard", …). */
export async function openTab(page: Page, name: RegExp): Promise<void> {
  await page.getByRole("tab", { name }).click();
}
