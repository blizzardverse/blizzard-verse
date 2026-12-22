/**
 * "setup" project: signs in the owner and the limited editor through the real
 * login API and stores their session cookies for the other projects.
 */
import { test as setup, expect } from "@playwright/test";
import { appOrigin, appUrl } from "./support/env";
import { readCreds, storageStatePath, type Role } from "./support/creds";
import { randomIp } from "./support/fixtures";

for (const role of ["owner", "editor"] as const satisfies readonly Role[]) {
  setup(`sign in as ${role}`, async ({ playwright }) => {
    const account = readCreds()[role];
    const ctx = await playwright.request.newContext({ baseURL: appUrl(), extraHTTPHeaders: { origin: appOrigin(), "x-forwarded-for": randomIp() } });
    const res = await ctx.post("/api/auth/login", { data: { email: account.email, password: account.password } });
    expect(res.status(), await res.text()).toBe(200);
    expect(await res.json()).toEqual({ mfaRequired: false });
    const session = await ctx.get("/api/auth/session");
    expect(session.status()).toBe(200);
    await ctx.storageState({ path: storageStatePath(role) });
    await ctx.dispose();
  });
}
