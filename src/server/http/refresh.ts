import "server-only";
import { revalidatePath } from "next/cache";

/**
 * Public pages are prerendered and rebuilt hourly. After a change in the admin, or a scheduled
 * publish, they are rebuilt on the next visit instead.
 */
export function refreshPublicSite(): void {
  try {
    revalidatePath("/", "layout");
  } catch {
    /* Called outside a request (scripts, tests): there is no page cache to clear. */
  }
}
