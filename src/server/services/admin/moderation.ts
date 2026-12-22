import "server-only";
import type { Filter, ObjectId } from "mongodb";
import { applyReviewStatsDelta, reviewStatsDelta } from "@/server/services/reviews/stats";
import { cols } from "@/server/db/collections";
import { queryTimeout } from "@/server/db/client";
import type { LeaderboardEntryDoc, ReportDoc, ReviewDoc } from "@/server/models/types";
import type { LeaderboardEntryAdminDTO, PageResult, ReportAdminDTO, ReviewAdminDTO } from "./dto";
import { assertCan, auditAdmin, iso, notFound, oid, pageResult, type AdminActor } from "./context";
import { gameTitleMap } from "./lookup";
import { leaderboardActionSchema, moderationQuerySchema, reportActionSchema, reviewActionSchema } from "./schemas";

const REVIEW_STATUSES = ["visible", "hidden", "pending"] as const;
const REPORT_STATUSES = ["open", "resolved", "dismissed"] as const;
const LB_STATUSES = ["flagged", "accepted", "rejected"] as const;

function pick<T extends string>(v: string | undefined, allowed: readonly T[]): T | undefined {
  return allowed.find((a) => a === v);
}

/* ------------------------------ Reviews ----------------------------- */

export async function listReviewsAdmin(ctx: AdminActor, rawQuery: unknown): Promise<PageResult<ReviewAdminDTO>> {
  assertCan(ctx, "moderation.manage");
  const q = moderationQuerySchema.parse(rawQuery);
  const status = pick(q.status, REVIEW_STATUSES);
  const filter: Filter<ReviewDoc> = status ? { status } : {};
  const c = await cols.reviews();
  const [docs, total] = await Promise.all([
    c.find(filter, { projection: { ipHash: 0, anonIdHash: 0 }, maxTimeMS: queryTimeout() }).sort({ createdAt: -1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).toArray(),
    c.countDocuments(filter, { maxTimeMS: queryTimeout() }),
  ]);
  const games = await gameTitleMap(docs.map((d) => d.gameId));
  return pageResult(
    docs.map((d) => ({
      id: d._id.toHexString(),
      game: games.get(d.gameId.toHexString()) ?? null,
      rating: d.rating,
      comment: d.comment ?? null,
      nickname: d.nickname ?? null,
      status: d.status,
      createdAt: d.createdAt.toISOString(),
    })),
    q.page,
    q.pageSize,
    total,
  );
}

export async function moderateReview(ctx: AdminActor, id: string, raw: unknown): Promise<void> {
  assertCan(ctx, "moderation.manage");
  const _id = oid(id);
  const { status } = reviewActionSchema.parse(raw);
  const c = await cols.reviews();
  const before = await c.findOneAndUpdate({ _id }, { $set: { status, updatedAt: new Date() } }, { projection: { gameId: 1, status: 1, rating: 1 }, maxTimeMS: queryTimeout() });
  if (!before) throw notFound("Review");
  // Game rating stats count visible reviews only.
  await applyReviewStatsDelta(before.gameId, reviewStatsDelta({ rating: before.rating, status: before.status }, { rating: before.rating, status }));
  await auditAdmin(ctx, status === "visible" ? "review.show" : "review.hide", { type: "review", id: _id }, { from: before.status, to: status, gameId: before.gameId.toHexString() });
}

export async function deleteReview(ctx: AdminActor, id: string): Promise<void> {
  assertCan(ctx, "moderation.manage");
  const _id = oid(id);
  const doc = await (await cols.reviews()).findOneAndDelete({ _id }, { projection: { gameId: 1, status: 1, rating: 1 }, maxTimeMS: queryTimeout() });
  if (!doc) throw notFound("Review");
  await applyReviewStatsDelta(doc.gameId, reviewStatsDelta({ rating: doc.rating, status: doc.status }, null));
  await auditAdmin(ctx, "review.delete", { type: "review", id: _id }, { gameId: doc.gameId.toHexString(), status: doc.status, rating: doc.rating });
}

/* ------------------------------ Reports ----------------------------- */

export async function listReportsAdmin(ctx: AdminActor, rawQuery: unknown): Promise<PageResult<ReportAdminDTO>> {
  assertCan(ctx, "moderation.manage");
  const q = moderationQuerySchema.parse(rawQuery);
  const status = pick(q.status, REPORT_STATUSES);
  const filter: Filter<ReportDoc> = status ? { status } : {};
  const c = await cols.reports();
  const [docs, total] = await Promise.all([
    c.find(filter, { projection: { ipHash: 0, anonIdHash: 0 }, maxTimeMS: queryTimeout() }).sort({ createdAt: -1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).toArray(),
    c.countDocuments(filter, { maxTimeMS: queryTimeout() }),
  ]);
  const games = await gameTitleMap(docs.map((d) => d.gameId));
  const resolverIds = docs.map((d) => d.resolvedBy).filter((x): x is ObjectId => Boolean(x));
  const resolvers = resolverIds.length
    ? new Map(
        (await (await cols.adminUsers()).find({ _id: { $in: resolverIds } }, { projection: { email: 1 }, maxTimeMS: queryTimeout() }).limit(100).toArray()).map((u) => [u._id.toHexString(), u.email]),
      )
    : new Map<string, string>();
  // Resolution notes live in the audit trail (ReportDoc has no note field).
  const notes = new Map<string, string>();
  if (docs.length) {
    const logs = await (await cols.auditLogs())
      .find({ targetType: "report", targetId: { $in: docs.map((d) => d._id.toHexString()) } }, { projection: { targetId: 1, meta: 1 }, maxTimeMS: queryTimeout() })
      .sort({ createdAt: -1 })
      .limit(200)
      .toArray();
    for (const l of logs) {
      const note = l.meta.note;
      if (l.targetId && typeof note === "string" && !notes.has(l.targetId)) notes.set(l.targetId, note);
    }
  }
  return pageResult(
    docs.map((d) => ({
      id: d._id.toHexString(),
      game: games.get(d.gameId.toHexString()) ?? null,
      reason: d.reason,
      details: d.details ?? null,
      status: d.status,
      resolvedByEmail: d.resolvedBy ? (resolvers.get(d.resolvedBy.toHexString()) ?? null) : null,
      resolvedAt: iso(d.resolvedAt),
      note: notes.get(d._id.toHexString()) ?? null,
      createdAt: d.createdAt.toISOString(),
    })),
    q.page,
    q.pageSize,
    total,
  );
}

export async function actOnReport(ctx: AdminActor, id: string, raw: unknown): Promise<void> {
  assertCan(ctx, "moderation.manage");
  const _id = oid(id);
  const { status, note } = reportActionSchema.parse(raw);
  const c = await cols.reports();
  const update =
    status === "open"
      ? { $set: { status, resolvedBy: null, resolvedAt: null } }
      : { $set: { status, resolvedBy: ctx.user._id, resolvedAt: new Date() } };
  const before = await c.findOneAndUpdate({ _id }, update, { projection: { status: 1, gameId: 1, reason: 1 }, maxTimeMS: queryTimeout() });
  if (!before) throw notFound("Report");
  const action = status === "resolved" ? "report.resolve" : status === "dismissed" ? "report.dismiss" : "report.reopen";
  await auditAdmin(ctx, action, { type: "report", id: _id }, { from: before.status, to: status, reason: before.reason, gameId: before.gameId.toHexString(), note: note ?? null });
}

export async function openReportCount(ctx: AdminActor): Promise<number> {
  assertCan(ctx, "moderation.manage");
  return (await cols.reports()).countDocuments({ status: "open" }, { maxTimeMS: queryTimeout() });
}

/* ---------------------------- Leaderboard --------------------------- */

export async function listLeaderboardAdmin(ctx: AdminActor, rawQuery: unknown): Promise<PageResult<LeaderboardEntryAdminDTO>> {
  assertCan(ctx, "moderation.manage");
  const q = moderationQuerySchema.parse(rawQuery);
  const status = pick(q.status, LB_STATUSES) ?? "flagged";
  const filter: Filter<LeaderboardEntryDoc> = { status };
  const c = await cols.leaderboard();
  const [docs, total] = await Promise.all([
    c.find(filter, { projection: { anonIdHash: 0, sessionNonce: 0 }, maxTimeMS: queryTimeout() }).sort({ createdAt: -1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).toArray(),
    c.countDocuments(filter, { maxTimeMS: queryTimeout() }),
  ]);
  const games = await gameTitleMap(docs.map((d) => d.gameId));
  return pageResult(
    docs.map((d) => ({
      id: d._id.toHexString(),
      game: games.get(d.gameId.toHexString()) ?? null,
      nickname: d.nickname,
      score: d.score,
      durationMs: d.durationMs,
      verified: d.verified,
      status: d.status,
      flags: d.flags,
      createdAt: d.createdAt.toISOString(),
    })),
    q.page,
    q.pageSize,
    total,
  );
}

export async function actOnLeaderboardEntry(ctx: AdminActor, id: string, raw: unknown): Promise<void> {
  assertCan(ctx, "moderation.manage");
  const _id = oid(id);
  const { action } = leaderboardActionSchema.parse(raw);
  const status = action === "approve" ? "accepted" : "rejected";
  const before = await (await cols.leaderboard()).findOneAndUpdate(
    { _id },
    { $set: { status, reviewedBy: ctx.user._id } },
    { projection: { status: 1, gameId: 1, score: 1, flags: 1 }, maxTimeMS: queryTimeout() },
  );
  if (!before) throw notFound("Score");
  await auditAdmin(ctx, action === "approve" ? "leaderboard.approve" : "leaderboard.reject", { type: "leaderboard_entry", id: _id }, {
    from: before.status,
    to: status,
    score: before.score,
    gameId: before.gameId.toHexString(),
    flags: before.flags.join(",").slice(0, 200),
  });
}

/** Counts for the dashboard "needs attention" strip. */
export async function moderationQueueCounts(ctx: AdminActor): Promise<{ openReports: number; pendingReviews: number; flaggedScores: number }> {
  assertCan(ctx, "moderation.manage");
  const opts = { maxTimeMS: queryTimeout() };
  const [openReports, pendingReviews, flaggedScores] = await Promise.all([
    (await cols.reports()).countDocuments({ status: "open" }, opts),
    (await cols.reviews()).countDocuments({ status: "pending" }, opts),
    (await cols.leaderboard()).countDocuments({ status: "flagged" }, opts),
  ]);
  return { openReports, pendingReviews, flaggedScores };
}
