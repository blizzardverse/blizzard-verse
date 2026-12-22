import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Browser checks for src/components/motion on /motion-lab (dev only, no DB):
 * reduced motion (OS + site preference), pointer-only effects, CLS, console/CSP errors.
 * Screenshots land in test-results/ui-motion/screens for design review.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const shots = path.resolve(here, "../../test-results/ui-motion/screens");

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

async function open(page: Page) {
  await page.addInitScript(() => {
    // Collect layout shifts from the very first paint. Shifts before the web
    // fonts finish loading are the font swap (root layout, font-display: swap),
    // not motion, so cls() only counts shifts after document.fonts.ready.
    const w = window as Window & { __shifts?: { t: number; v: number }[]; __fontsAt?: number };
    w.__shifts = [];
    window.addEventListener("load", () => {
      void document.fonts.ready.then(() => {
        w.__fontsAt = performance.now();
      });
    });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) w.__shifts?.push({ t: e.startTime, v: e.value });
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto("/motion-lab", { waitUntil: "load" });
  await expect(page.getByRole("heading", { level: 1, name: "Frost 2048" })).toBeVisible();
  // Wait for hydration: effects (snow, reveal, count-up) only run after it.
  await expect(page.getByTestId("motion-state")).toHaveAttribute("data-hydrated", "true", { timeout: 20_000 });
}

const cls = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    const w = window as Window & { __shifts?: { t: number; v: number }[]; __fontsAt?: number };
    const after = w.__fontsAt ?? 0;
    return (w.__shifts ?? []).filter((s) => s.t > after).reduce((sum, s) => sum + s.v, 0);
  });
const runningWordAnimations = (page: Page) =>
  page.evaluate(() => document.querySelector("[data-motion-reveal]")?.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length ?? -1);
const layoutBox = (page: Page, sel: string) =>
  page.evaluate((s) => {
    const el = document.querySelector<HTMLElement>(s);
    return el ? { top: el.offsetTop, left: el.offsetLeft, w: el.offsetWidth, h: el.offsetHeight } : null;
  }, sel);

test.describe("motion on", () => {
  test("hero reveal plays once, layout never moves, no console errors", async ({ page }, info) => {
    const errors = watchErrors(page);
    await open(page);
    const h1Before = await layoutBox(page, "#hero-title");
    const playBefore = await layoutBox(page, "[data-testid=hero-play]");
    const word = page.locator("[data-motion-reveal] span span").first();
    expect(await word.evaluate((el) => getComputedStyle(el).animationName)).not.toBe("none");
    await page.waitForTimeout(1600);
    expect(await runningWordAnimations(page)).toBe(0);
    expect(await layoutBox(page, "#hero-title")).toEqual(h1Before);
    expect(await layoutBox(page, "[data-testid=hero-play]")).toEqual(playBefore);
    // Accessible name stays the plain title (no duplicated sr-only text).
    expect(await page.locator("#hero-title").innerText()).toBe("Frost 2048");
    await page.screenshot({ path: path.join(shots, `motion-lab-${info.project.name}.png`) });
    await page.screenshot({ path: path.join(shots, `motion-lab-${info.project.name}-full.png`), fullPage: true });
    expect(await cls(page)).toBe(0);
    expect(errors).toEqual([]);
  });

  test("snow: canvas on desktop only, pauses off screen", async ({ page }, info) => {
    await open(page);
    const canvas = page.locator("[data-pixel-snow]");
    if (info.project.name === "mobile") {
      await page.waitForTimeout(2000);
      await expect(canvas).toHaveCount(0);
      return;
    }
    await expect(canvas).toHaveAttribute("data-running", "true", { timeout: 5000 });
    const size = await canvas.evaluate((c: HTMLCanvasElement) => ({ w: c.width, cssW: c.getBoundingClientRect().width }));
    expect(size.w).toBeLessThanOrEqual(Math.ceil(size.cssW / 3) + 1); // drawn at 1/3 resolution
    const frame = () => canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
    await page.waitForTimeout(800);
    const a = await frame();
    await page.waitForTimeout(400);
    expect(await frame()).not.toBe(a); // animating on screen
    await page.locator("#below h2").scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const b = await frame();
    await page.waitForTimeout(600);
    expect(await frame()).toBe(b); // paused off screen
  });

  test("spotlight follows a mouse, never touch", async ({ page }, info) => {
    await open(page);
    const thumb = page.locator("[data-testid=spot-card] [data-spotlight]");
    await thumb.scrollIntoViewIfNeeded();
    const box = await thumb.boundingBox();
    if (!box) throw new Error("no card");
    if (info.project.name === "mobile") {
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(200);
      await expect(thumb).not.toHaveAttribute("data-spot-on");
      return;
    }
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.4);
    await expect(thumb).toHaveAttribute("data-spot-on");
    expect(await thumb.evaluate((el) => el.style.getPropertyValue("--bv-spot-x"))).toMatch(/px$/);
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(shots, "spotlight-desktop.png"), clip: { x: box.x - 16, y: box.y - 16, width: box.width + 32, height: box.height + 80 } });
    await page.mouse.move(5, 5);
    await expect(thumb).not.toHaveAttribute("data-spot-on");
  });

  test("magnetic Play: small capped pull for a mouse, nothing for touch", async ({ page }, info) => {
    await open(page);
    const wrap = page.locator("[data-magnetic]").first();
    const box = await wrap.boundingBox();
    if (!box) throw new Error("no button");
    if (info.project.name === "mobile") {
      await page.locator("[data-testid=hero-play]").tap();
      expect(await wrap.evaluate((el) => el.style.transform)).toBe("");
      return;
    }
    await page.mouse.move(box.x + box.width + 12, box.y + box.height / 2);
    await page.waitForTimeout(600);
    const t = await wrap.evaluate((el) => el.style.transform);
    const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(t);
    expect(m).not.toBeNull();
    expect(Math.abs(Number(m?.[1]))).toBeGreaterThan(1);
    expect(Math.abs(Number(m?.[1]))).toBeLessThanOrEqual(6.5);
    await page.mouse.move(box.x + box.width + 300, box.y + 300);
    await expect.poll(() => wrap.evaluate((el) => el.style.transform), { timeout: 3000 }).toBe("");
  });

  test("favorite spark answers the click and cleans up", async ({ page }) => {
    await open(page);
    const btn = page.getByTestId("spark-favorite");
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
    await expect(page.locator("[data-spark-burst]")).toHaveCount(1);
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("[data-spark-burst]")).toHaveCount(0, { timeout: 2000 });
    await btn.click(); // remove: no spark
    await expect(page.locator("[data-spark-burst]")).toHaveCount(0);
  });

  test("below the fold: items settle in, counts count up, no layout shift", async ({ page }) => {
    await open(page);
    const items = page.getByTestId("reveal-item");
    expect(await items.first().evaluate((el) => el.style.opacity)).toBe("0");
    const before = await layoutBox(page, "[data-testid=reveal-item]:nth-child(5)");
    const count = page.locator("#below [data-count-up]").first();
    expect(await count.locator("span").nth(2).innerText()).toBe("0");
    const wBefore = await count.evaluate((el) => el.getBoundingClientRect().width);
    await page.locator("#below h2").scrollIntoViewIfNeeded();
    await page.waitForTimeout(1800);
    expect(await count.locator("span").nth(2).innerText()).toBe("300,570");
    expect(await count.evaluate((el) => el.getBoundingClientRect().width)).toBe(wBefore);
    await page.mouse.wheel(0, 1200);
    await page.waitForTimeout(1200);
    for (const el of await items.all()) expect(await el.evaluate((n) => getComputedStyle(n).opacity)).toBe("1");
    expect(await layoutBox(page, "[data-testid=reveal-item]:nth-child(5)")).toEqual(before);
    expect(await cls(page)).toBe(0);
  });

  test("numbers already on screen never animate", async ({ page }, info) => {
    test.skip(info.project.name === "mobile", "covered on desktop");
    await page.setViewportSize({ width: 1280, height: 1400 }); // the card grid is on screen at load
    await open(page);
    const first = page.locator("#cards [data-count-up]").first();
    expect(await first.locator("span").nth(2).innerText()).toBe("128.4K plays");
  });
});

test.describe("reduced motion", () => {
  test("OS setting: everything static and visible, still error-free", async ({ page }, info) => {
    const errors = watchErrors(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page);
    expect(await runningWordAnimations(page)).toBe(0);
    expect(await page.locator("[data-motion-reveal] span span").first().evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
    await expect(page.getByTestId("motion-state")).toHaveText("Motion off");
    if (info.project.name === "desktop") {
      // Still frame only.
      await expect(page.locator("[data-pixel-snow]")).toHaveAttribute("data-running", "false", { timeout: 5000 });
      const thumb = page.locator("[data-testid=spot-card] [data-spotlight]");
      const box = await thumb.boundingBox();
      if (box) await page.mouse.move(box.x + 20, box.y + 20);
      await page.waitForTimeout(200);
      await expect(thumb).not.toHaveAttribute("data-spot-on");
    }
    for (const el of await page.getByTestId("reveal-item").all()) expect(await el.evaluate((n) => n.style.opacity)).toBe("");
    const count = page.locator("#below [data-count-up]").first();
    expect(await count.locator("span").nth(2).innerText()).toBe("300,570");
    const btn = page.getByTestId("spark-favorite");
    await btn.click();
    await page.waitForTimeout(50);
    await expect(page.locator("[data-spark-burst]")).toHaveCount(0);
    await page.screenshot({ path: path.join(shots, `motion-lab-${info.project.name}-reduced.png`) });
    expect(await cls(page)).toBe(0);
    expect(errors).toEqual([]);
  });

  test("site preference: reduce wins over a motion-friendly OS", async ({ page }, info) => {
    await open(page);
    await page.getByTestId("site-motion-toggle").click();
    await expect(page.getByTestId("motion-state")).toHaveText("Motion off");
    await page.reload({ waitUntil: "load" });
    await expect(page.getByTestId("motion-state")).toHaveText("Motion off");
    // The CSS reveal starts before hydration; hydration must finish it at once.
    await expect.poll(() => runningWordAnimations(page), { timeout: 2000 }).toBe(0);
    if (info.project.name === "desktop") await expect(page.locator("[data-pixel-snow]")).toHaveAttribute("data-running", "false", { timeout: 5000 });
    for (const el of await page.getByTestId("reveal-item").all()) expect(await el.evaluate((n) => n.style.opacity)).toBe("");
    await page.getByTestId("spark-favorite").click();
    await expect(page.locator("[data-spark-burst]")).toHaveCount(0);
  });
});
