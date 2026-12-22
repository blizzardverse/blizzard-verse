import "server-only";
import { cols } from "@/server/db/collections";
import { audit } from "@/server/security/audit";

/** Flips scheduled games whose publishAt has passed to published (keeping the first publishedAt). */
export async function publishScheduled(now: Date = new Date()): Promise<{ published: number }> {
  const games = await cols.games();
  const due = await games.find({ status: "scheduled", publishAt: { $lte: now } }, { projection: { _id: 1, slug: 1 } }).limit(500).toArray();
  let published = 0;
  for (const g of due) {
    const res = await games.updateOne({ _id: g._id, status: "scheduled" }, [
      { $set: { status: "published", publishedAt: { $ifNull: ["$publishedAt", now] }, updatedAt: now } },
    ]);
    if (res.modifiedCount === 1) {
      published++;
      await audit({ action: "job.game.published", targetType: "game", targetId: g._id, meta: { slug: g.slug } });
    }
  }
  return { published };
}

/** Publishes the newest due scheduled homepage config; older due ones and the previous published config are superseded. */
export async function publishScheduledHomepage(now: Date = new Date()): Promise<{ published: number; superseded: number }> {
  const configs = await cols.homepageConfigs();
  const due = await configs.find({ status: "scheduled", publishAt: { $lte: now } }, { sort: { version: -1 } }).limit(50).toArray();
  const [latest, ...older] = due;
  if (!latest) return { published: 0, superseded: 0 };
  const sup = await configs.updateMany(
    { $or: [{ status: "published" }, { _id: { $in: older.map((c) => c._id) } }] },
    { $set: { status: "superseded" } },
  );
  await configs.updateOne({ _id: latest._id }, { $set: { status: "published", publishedAt: now } });
  await audit({ action: "job.homepage.published", targetType: "homepage", targetId: latest._id, meta: { version: latest.version } });
  return { published: 1, superseded: sup.modifiedCount };
}
