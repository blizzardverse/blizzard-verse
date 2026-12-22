import { MongoClient } from "mongodb";

/**
 * Integration tests need a real MongoDB at MONGODB_URI. Detect quickly
 * (~1.5 s) and let suites `describe.skip` with a clear reason instead of
 * hanging when no server is available.
 */
let cached: Promise<{ ok: boolean; reason: string }> | undefined;

export function mongoAvailability(): Promise<{ ok: boolean; reason: string }> {
  cached ??= (async () => {
    const uri = process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017";
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 1500, connectTimeoutMS: 1500 });
    try {
      await client.connect();
      await client.db("admin").command({ ping: 1 });
      return { ok: true, reason: "" };
    } catch (err) {
      return { ok: false, reason: `MongoDB not reachable at MONGODB_URI (${err instanceof Error ? err.message.split("\n")[0] : "unknown"}). Integration tests skipped; start MongoDB or set MONGODB_URI to run them.` };
    } finally {
      await client.close().catch(() => undefined);
    }
  })();
  return cached;
}

export async function integrationDescribe(): Promise<boolean> {
  const a = await mongoAvailability();
  if (!a.ok) console.warn(`\n[integration] SKIPPED: ${a.reason}\n`);
  return a.ok;
}
