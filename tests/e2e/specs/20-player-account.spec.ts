/** Journey 20: a player makes an account, plays, and carries on in another browser. */
import { test, expect, uniqueSuffix } from "../support/fixtures";
import { gameFrame, gameState, openGame } from "../support/games";

const PASS = "sunny six over cover";

test.describe("journey 20: player accounts", () => {
  test("progress follows the player to another device, and leaves this one at sign-out", async ({ page, anonPage }) => {
    test.setTimeout(180_000);
    const name = `Pip ${uniqueSuffix()}`.slice(0, 20).trim();

    await page.goto("/account?game=frost-2048");
    await page.getByRole("radio", { name: "I am new here" }).click();
    await page.getByLabel("Player name").fill(name);
    await page.getByLabel("Password", { exact: true }).fill("short");
    await page.getByRole("button", { name: "Create an account" }).click();
    await expect(page.getByText("Use at least 8 characters.")).toBeVisible();
    await page.getByLabel("Password", { exact: true }).fill(PASS);
    await page.getByRole("button", { name: "Create an account" }).click();
    await expect(page.getByRole("heading", { name: "Keep this recovery code" })).toBeVisible();
    await page.getByRole("button", { name: "I have it" }).click();
    await expect(page.getByRole("banner").getByRole("link", { name: `Your account, ${name}` })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to Frost 2048" })).toBeVisible();

    await openGame(page, "frost-2048");
    const frame = await gameFrame(page);
    await expect.poll(async () => (await gameState<{ phase: string }>(frame)).phase, { timeout: 40_000 }).toBe("play");
    // The same message a game sends when it saves; it goes to the account a few seconds later. The game may have saved on its own just before, so wait for this one.
    const sent = page.waitForResponse((r) => r.url().includes("/api/v1/player/saves/frost-2048") && r.request().method() === "PUT" && !!r.request().postData()?.includes("4321"), { timeout: 30_000 });
    await frame.evaluate(() => window.parent.postMessage({ bv: 1, type: "save", payload: { data: { best: 4321, coins: 0, runs: 7, music: true, data: {} } } }, "*"));
    expect((await sent).status()).toBe(200);

    const second = await anonPage();
    await second.goto("/account");
    await second.getByLabel("Player name").fill(name.toLowerCase());
    await second.getByLabel("Password", { exact: true }).fill("not my password");
    await second.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(second.getByText("That name and password don't belong together.")).toBeVisible();
    await second.waitForTimeout(700); // the short pause after a wrong try
    await second.getByLabel("Password", { exact: true }).fill(PASS);
    await second.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(second.getByRole("heading", { name: `Hello, ${name}` })).toBeVisible();
    await second.goto("/my");
    await expect(second.getByRole("row", { name: /Frost 2048/ })).toContainText("4,321");

    await second.goto("/account");
    await second.getByRole("button", { name: "Sign out" }).click();
    await expect(second.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await second.goto("/my");
    await expect(second.getByRole("row", { name: /Frost 2048/ })).toHaveCount(0);
  });

  test("another site can't use the sign-in", async ({ page, request }) => {
    const res = await request.post("/api/v1/player/session", { headers: { origin: "https://evil.example" }, data: { name: "Someone", password: PASS } });
    expect(res.status()).toBe(403);
    await page.goto("/account");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });
});
