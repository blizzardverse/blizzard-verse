import "server-only";
import { parseEnv } from "@/config/env";
import { logger } from "@/server/logger";

/**
 * The public site never depends on the database. Everything it needs ships with the build; when
 * MongoDB, Redis and the secrets are configured, the admin's content is added on top. This module
 * decides whether that is the case and makes sure a slow or broken database costs one short wait,
 * not a broken page.
 */
let checked: boolean | null = null;

export function servicesConfigured(): boolean {
  if (checked !== null) return checked;
  const e = parseEnv(process.env);
  checked = e.ok;
  if (!e.ok && process.env.MONGODB_URI) logger.warn("services_off", { reason: "The admin, accounts and leaderboards stay off until these settings are fixed. The public site is not affected.", issues: e.issues.slice(0, 20) });
  return checked;
}

const WAIT_MS = 6000;
const COOL_MS = 60_000;
let coldUntil = 0;

/** Reads from the database, or returns the fallback when it is off, slow or failing. */
export async function fromCms<T>(what: string, read: () => Promise<T>, fallback: T): Promise<T> {
  if (!servicesConfigured() || Date.now() < coldUntil) return fallback;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([read(), new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("timed out")), WAIT_MS); })]);
  } catch (err) {
    coldUntil = Date.now() + COOL_MS;
    logger.warn("cms_unavailable", { what, error: err instanceof Error ? err.message.slice(0, 200) : "unknown" });
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

/** Test hook. */
export function resetCmsState(): void {
  checked = null;
  coldUntil = 0;
}
