/** Journey 7: admin login, generic errors, no account enumeration. */
import type { Page } from "@playwright/test";
import { test, expect, jsonOf, uniqueSuffix } from "../support/fixtures";
import { readCreds } from "../support/creds";

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test.describe("journey 7: admin sign-in", () => {
  test("wrong password and unknown email show the same generic error", async ({ page }) => {
    const { probe } = readCreds();
    await page.goto("/admin/login");
    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();

    await signIn(page, probe.email, "Wrong-Password-123");
    const alert = page.getByRole("alert");
    await expect(alert).toHaveText("Invalid email or password.");

    await signIn(page, `nobody-${uniqueSuffix()}@example.test`, "Wrong-Password-123");
    await expect(alert).toHaveText("Invalid email or password.");
    await expect(page).toHaveURL(/\/admin\/login/);
  });

  test("API: unknown email and wrong password are indistinguishable", async ({ api }) => {
    const { probe } = readCreds();
    const wrong = await api.post("/api/auth/login", { data: { email: probe.email, password: "Wrong-Password-123" } });
    const unknown = await api.post("/api/auth/login", { data: { email: `nobody-${uniqueSuffix()}@example.test`, password: "Wrong-Password-123" } });
    expect(wrong.status()).toBe(401);
    expect(unknown.status()).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
    expect(await jsonOf<{ error: { message: string } }>(wrong)).toEqual({ error: { code: "unauthorized", message: "Invalid email or password." } });
    expect(wrong.headers()["set-cookie"]).toBeUndefined();
    expect(unknown.headers()["set-cookie"]).toBeUndefined();
  });

  test("valid credentials open the dashboard; signing out ends the session", async ({ page }) => {
    const { probe } = readCreds();
    await page.goto("/admin/login");
    await signIn(page, probe.email, probe.password);
    await expect(page).toHaveURL(/\/admin\/dashboard$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // Admin pages are never indexed or cached.
    const res = await page.request.get("/admin/dashboard");
    expect(res.headers()["x-robots-tag"]).toContain("noindex");
    expect(res.headers()["cache-control"]).toContain("no-store");

    await page.getByRole("button", { name: probe.name }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/admin\/login/);
    await page.goto("/admin/dashboard");
    await expect(page).toHaveURL(/\/admin\/login/);
  });
});
