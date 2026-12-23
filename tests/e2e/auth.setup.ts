/**
 * "setup" project: signs in the owner and the limited editor through the real
 * login API, sets up two-step verification for them (no admin page or API works
 * without it) and stores their session cookies for the other projects.
 */
import { test as setup, expect } from "@playwright/test";
import { totp } from "../../src/server/services/auth/totp";
import { appOrigin, appUrl } from "./support/env";
import { ADMIN_UA, readCreds, storageStatePath, type Role } from "./support/creds";
import { randomIp } from "./support/fixtures";

for (const role of ["owner", "editor"] as const satisfies readonly Role[]) {
  setup(`sign in as ${role}`, async ({ playwright }) => {
    const account = readCreds()[role];
    const ctx = await playwright.request.newContext({ baseURL: appUrl(), userAgent: ADMIN_UA, extraHTTPHeaders: { origin: appOrigin(), "x-forwarded-for": randomIp() } });
    const res = await ctx.post("/api/auth/login", { data: { email: account.email, password: account.password } });
    expect(res.status(), await res.text()).toBe(200);
    expect(await res.json()).toEqual({ mfaRequired: false });
    const session = await ctx.get("/api/auth/session");
    expect(session.status()).toBe(200);

    const headers = { "x-csrf-token": ((await session.json()) as { csrfToken: string }).csrfToken };
    const started = await ctx.post("/api/auth/mfa/setup", { headers });
    expect(started.status(), await started.text()).toBe(200);
    const { secret } = (await started.json()) as { secret: string };
    const enabled = await ctx.post("/api/auth/mfa/enable", { headers, data: { code: totp(secret) } });
    expect(enabled.status(), await enabled.text()).toBe(200);
    expect((await ctx.get("/api/admin/games")).status()).toBe(200);

    await ctx.storageState({ path: storageStatePath(role) });
    await ctx.dispose();
  });
}
