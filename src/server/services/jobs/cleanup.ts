import "server-only";
import type { ObjectId } from "mongodb";
import { cols } from "@/server/db/collections";
import { logger } from "@/server/logger";
import { deletePackage } from "@/server/services/packages";

export const PACKAGE_GRACE_DAYS = 7;
export const KEEP_PACKAGES_PER_GAME = 3;

/**
 * Removes orphaned game packages from storage + DB: older than the grace
 * period, not the active package of any game, and either rejected, detached
 * from a (deleted) game, or beyond the newest KEEP_PACKAGES_PER_GAME uploads
 * of their game (kept for rollback).
 */
export async function cleanupStorage(now: Date = new Date()): Promise<{ deletedPackages: number; deletedObjects: number }> {
  const cutoff = new Date(now.getTime() - PACKAGE_GRACE_DAYS * 86400_000);
  const games = await cols.games();
  const packages = await cols.gamePackages();
  const active = new Set((await games.distinct("source.packageId", { "source.packageId": { $ne: null } })).flatMap((id: ObjectId | null) => (id ? [id.toHexString()] : [])));
  const gameIds = new Set((await games.distinct("_id")).map((id: ObjectId) => id.toHexString()));

  const candidates = await packages.find({ createdAt: { $lt: cutoff } }, { projection: { _id: 1, gameId: 1, status: 1, createdAt: 1 }, sort: { createdAt: -1 } }).limit(2000).toArray();
  const keptPerGame = new Map<string, number>();
  // Newest packages of each game (including recent ones) count toward the keep limit.
  const recent = await packages.find({ createdAt: { $gte: cutoff }, status: "ready" }, { projection: { gameId: 1 } }).limit(5000).toArray();
  for (const p of recent) if (p.gameId) keptPerGame.set(p.gameId.toHexString(), (keptPerGame.get(p.gameId.toHexString()) ?? 0) + 1);

  let deletedPackages = 0;
  let deletedObjects = 0;
  for (const p of candidates) {
    const id = p._id.toHexString();
    if (active.has(id)) continue;
    const gid = p.gameId?.toHexString() ?? null;
    let orphan = p.status !== "ready" || !gid || !gameIds.has(gid);
    if (!orphan && gid) {
      const kept = keptPerGame.get(gid) ?? 0;
      if (kept >= KEEP_PACKAGES_PER_GAME) orphan = true;
      else keptPerGame.set(gid, kept + 1);
    }
    if (!orphan) continue;
    try {
      deletedObjects += await deletePackage(p._id);
      deletedPackages++;
    } catch (err) {
      logger.error("package_cleanup_failed", { packageId: id, error: err instanceof Error ? err.message : "unknown" });
    }
  }
  return { deletedPackages, deletedObjects };
}
