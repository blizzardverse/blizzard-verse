import "server-only";
import { logger } from "@/server/logger";

/** Runs a page data load; returns null (and logs) on failure so the page can render an error state. */
export async function safeLoad<T>(what: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    logger.error("admin_page_load_failed", { what, error: err instanceof Error ? err.message : "unknown" });
    return null;
  }
}
