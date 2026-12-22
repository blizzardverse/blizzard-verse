import { closeMongo } from "../../src/server/db/client";
import { redisClient } from "../../src/server/security/rate-limit";

export async function shutdown(): Promise<void> {
  await closeMongo().catch(() => undefined);
  try {
    const r = redisClient();
    if (r) await r.quit();
  } catch {
    /* redis not configured */
  }
}

export function runMain(main: () => Promise<void>): void {
  main()
    .then(shutdown)
    .catch(async (err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      await shutdown();
      process.exit(1);
    });
}
