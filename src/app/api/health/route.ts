import { publicRoute, json } from "@/server/http/handler";
import { db } from "@/server/db/client";
import { redisClient } from "@/server/security/rate-limit";

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);
}

/** Liveness/readiness: pings MongoDB and Redis. Never returns config or error details. */
export const GET = publicRoute(async () => {
  const [dbOk, redis] = await Promise.all([
    withTimeout(db().then((d) => d.command({ ping: 1 })), 2500).then(() => true, () => false),
    (async (): Promise<"ok" | "error" | "disabled"> => {
      const r = redisClient();
      if (!r) return "disabled";
      return withTimeout(r.ping(), 1500).then((v) => (v === "PONG" ? "ok" : "error"), () => "error" as const);
    })(),
  ]);
  const ok = dbOk && redis !== "error";
  return json(
    { status: ok ? "ok" : "degraded", checks: { db: dbOk ? "ok" : "error", redis }, time: new Date().toISOString() },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
});
