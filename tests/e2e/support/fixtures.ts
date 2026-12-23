/**
 * Shared fixtures for the e2e specs.
 *
 * - Every test gets its own client IP (X-Forwarded-For; the e2e server runs
 *   with TRUSTED_PROXY_HOPS=1), so per-IP rate limits never leak between tests.
 * - Every browser context pre-answers the analytics consent bar (so it never
 *   covers controls) and records BlizzardVerse SDK postMessages that reach the
 *   top window in `window.__bvMessages` (used to assert that a game posted `ready`).
 * - `api`: anonymous API client that sends a same-origin Origin header.
 * - `adminApi(role)`: API client with an admin session + CSRF token.
 * - `anonPage()`: an extra, signed-out page (e.g. inside admin specs).
 */
import { randomBytes } from "node:crypto";
import { test as base, expect, type APIRequestContext, type APIResponse, type BrowserContext, type Page } from "@playwright/test";
import { appOrigin, appUrl } from "./env";
import { ADMIN_UA, storageStatePath, type Role } from "./creds";

export { expect };

export interface BvMessage {
  type: string;
  payload: Record<string, unknown> | null;
  /** True when event.source was the platform player's iframe. */
  fromPlayer: boolean;
}

export interface AdminApi {
  readonly request: APIRequestContext;
  readonly csrfToken: string;
  get(path: string): Promise<APIResponse>;
  post(path: string, data?: unknown, headers?: Record<string, string>): Promise<APIResponse>;
  put(path: string, data?: unknown): Promise<APIResponse>;
  del(path: string, data?: unknown): Promise<APIResponse>;
  upload(path: string, file: { name: string; mimeType: string; buffer: Buffer }): Promise<APIResponse>;
}

export function randomIp(): string {
  const b = randomBytes(3);
  return `10.${b[0] ?? 1}.${b[1] ?? 2}.${Math.max(1, b[2] ?? 3)}`;
}

export function uniqueSuffix(): string {
  return `${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
}

/** Runs in every frame before page scripts. Only acts in the top window. */
const INIT_SCRIPT = `(() => {
  if (window.top !== window) return;
  try {
    if (!localStorage.getItem("bv:v1:consent")) localStorage.setItem("bv:v1:consent", JSON.stringify({ value: "denied", at: Date.now() }));
  } catch (e) { /* storage unavailable */ }
  window.__bvMessages = [];
  window.addEventListener("message", (e) => {
    const d = e.data;
    if (!d || typeof d !== "object" || d.bv !== 1 || typeof d.type !== "string") return;
    const frame = document.querySelector(".player iframe");
    window.__bvMessages.push({ type: d.type, payload: d.payload && typeof d.payload === "object" ? d.payload : null, fromPlayer: !!frame && e.source === frame.contentWindow });
  }, true);
})();`;

export async function prepareContext(context: BrowserContext): Promise<void> {
  await context.addInitScript({ content: INIT_SCRIPT });
}

export async function bvMessages(page: Page, type?: string): Promise<BvMessage[]> {
  const all = await page.evaluate(() => (window as unknown as { __bvMessages?: BvMessage[] }).__bvMessages ?? []);
  return type ? all.filter((m) => m.type === type) : all;
}

export async function jsonOf<T>(res: APIResponse): Promise<T> {
  return (await res.json()) as T;
}

interface Fixtures {
  clientIp: string;
  api: APIRequestContext;
  adminApi: (role: Role) => Promise<AdminApi>;
  anonPage: () => Promise<Page>;
}

export const test = base.extend<Fixtures>({
  clientIp: async ({}, provide) => {
    await provide(randomIp());
  },
  extraHTTPHeaders: async ({ clientIp }, provide) => {
    await provide({ "x-forwarded-for": clientIp });
  },
  context: async ({ context }, provide) => {
    await prepareContext(context);
    await provide(context);
  },
  api: async ({ playwright, clientIp }, provide) => {
    const ctx = await playwright.request.newContext({ baseURL: appUrl(), extraHTTPHeaders: { origin: appOrigin(), "x-forwarded-for": clientIp } });
    await provide(ctx);
    await ctx.dispose();
  },
  adminApi: async ({ playwright, clientIp }, provide) => {
    const opened: APIRequestContext[] = [];
    await provide(async (role) => {
      const request = await playwright.request.newContext({
        baseURL: appUrl(),
        userAgent: ADMIN_UA,
        storageState: storageStatePath(role),
        extraHTTPHeaders: { origin: appOrigin(), "x-forwarded-for": clientIp },
      });
      opened.push(request);
      const res = await request.get("/api/auth/session");
      expect(res.status(), `admin session for ${role} (did the setup project run?)`).toBe(200);
      const { csrfToken } = await jsonOf<{ csrfToken: string }>(res);
      const h = (extra?: Record<string, string>) => ({ "x-csrf-token": csrfToken, ...extra });
      return {
        request,
        csrfToken,
        get: (path) => request.get(path),
        post: (path, data = {}, headers) => request.post(path, { data, headers: h(headers) }),
        put: (path, data = {}) => request.put(path, { data, headers: h() }),
        del: (path, data) => request.delete(path, data === undefined ? { headers: h() } : { data, headers: h() }),
        upload: (path, file) => request.post(path, { multipart: { file }, headers: h() }),
      };
    });
    for (const r of opened) await r.dispose();
  },
  anonPage: async ({ browser, clientIp }, provide, testInfo) => {
    const contexts: BrowserContext[] = [];
    await provide(async () => {
      const ctx = await browser.newContext({
        viewport: testInfo.project.use.viewport,
        userAgent: testInfo.project.use.userAgent,
        deviceScaleFactor: testInfo.project.use.deviceScaleFactor,
        isMobile: testInfo.project.use.isMobile,
        hasTouch: testInfo.project.use.hasTouch,
        baseURL: appUrl(),
        storageState: undefined,
        extraHTTPHeaders: { "x-forwarded-for": clientIp },
      });
      contexts.push(ctx);
      await prepareContext(ctx);
      return ctx.newPage();
    });
    for (const c of contexts) await c.close();
  },
});
