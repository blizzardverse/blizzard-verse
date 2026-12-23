/** Journey 7: admin login, generic errors, no account enumeration, two-step verification from the first sign-in on. */
import type { Page } from "@playwright/test";
import { test, expect, jsonOf, uniqueSuffix } from "../support/fixtures";
import { totp } from "../../../src/server/services/auth/totp";
import { readCreds } from "../support/creds";

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test.describe("journey 7: admin sign-in", () => {
  test("wrong password and unknown email show the same generic error", async ({ page }) => {
    const probe = readCreds().probes[0]!;
    await page.goto("/admin/login");
    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();

    await signIn(page, probe.email, "Wrong-Password-123");
    const alert = page.getByRole("alert").filter({ hasText: /\S/ });
    await expect(alert).toHaveText("Invalid email or password.");

    await signIn(page, `nobody-${uniqueSuffix()}@example.test`, "Wrong-Password-123");
    await expect(alert).toHaveText("Invalid email or password.");
    await expect(page).toHaveURL(/\/admin\/login/);
  });

  test("API: unknown email and wrong password are indistinguishable", async ({ api }) => {
    const probe = readCreds().probes[1]!;
    const wrong = await api.post("/api/auth/login", { data: { email: probe.email, password: "Wrong-Password-123" } });
    const unknown = await api.post("/api/auth/login", { data: { email: `nobody-${uniqueSuffix()}@example.test`, password: "Wrong-Password-123" } });
    expect(wrong.status()).toBe(401);
    expect(unknown.status()).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
    expect(await jsonOf<{ error: { message: string } }>(wrong)).toEqual({ error: { code: "unauthorized", message: "Invalid email or password." } });
    expect(wrong.headers()["set-cookie"]).toBeUndefined();
    expect(unknown.headers()["set-cookie"]).toBeUndefined();
  });

  test("first sign-in sets up two-step verification; from then on it takes both steps", async ({ page }, info) => {
    const { newcomers } = readCreds();
    const me = newcomers[Math.min(info.retry, newcomers.length - 1)]!;
    await page.goto("/admin/login");
    await signIn(page, me.email, me.password);

    // Nothing else in the admin area opens before it is set up.
    await expect(page.getByRole("heading", { level: 1, name: "Set up two-step verification" })).toBeVisible();
    await page.goto("/admin/games");
    await expect(page).toHaveURL(/\/admin\/setup-mfa$/);

    await page.getByRole("button", { name: "Set up two-step verification" }).click();
    await page.getByRole("button", { name: "Reveal" }).first().click();
    const secret = await page.getByLabel("Authenticator secret key", { exact: true }).innerText();
    await page.getByLabel("Verification code").fill(totp(secret));
    await page.getByRole("button", { name: "Turn on" }).click();
    await expect(page.getByRole("list", { name: "Recovery codes" }).getByRole("listitem")).toHaveCount(10);
    await page.getByLabel(/I stored them somewhere safe/).check();
    await page.getByRole("button", { name: "I've saved my recovery codes" }).click();
    await expect(page).toHaveURL(/\/admin\/dashboard$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    // Admin pages are never indexed or cached.
    const res = await page.request.get("/admin/dashboard");
    expect(res.headers()["x-robots-tag"]).toContain("noindex");
    expect(res.headers()["cache-control"]).toContain("no-store");

    await page.getByRole("button", { name: me.name }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/admin\/login/);
    await page.goto("/admin/dashboard");
    await expect(page).toHaveURL(/\/admin\/login/);

    await signIn(page, me.email, me.password);
    await expect(page.getByRole("heading", { level: 1, name: "Two-step verification" })).toBeVisible();
    await page.getByLabel("Authentication code").fill("000000");
    await page.getByRole("button", { name: "Verify and sign in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toBeVisible();
    // A code works once, so this is the next one.
    await page.getByLabel("Authentication code").fill(totp(secret, Date.now() + 30_000));
    await page.getByRole("button", { name: "Verify and sign in" }).click();
    await expect(page).toHaveURL(/\/admin\/dashboard$/);
  });
});
