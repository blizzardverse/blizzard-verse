import "server-only";
import type { IndexDescription } from "mongodb";
import { db } from "./client";
import { COLLECTION_NAMES as C } from "./collections";
import { env } from "@/config/env";

/**
 * All indexes, created idempotently by `pnpm db:init` (scripts/db-init.ts)
 * and on deploy. TTL indexes enforce data retention for sessions, tokens and
 * raw analytics events.
 */
export function indexPlan(): Record<string, IndexDescription[]> {
  const retentionSeconds = env().ANALYTICS_RETENTION_DAYS * 86400;
  return {
    [C.adminUsers]: [{ key: { email: 1 }, unique: true }, { key: { roleId: 1 } }],
    [C.adminRoles]: [{ key: { key: 1 }, unique: true }],
    [C.adminSessions]: [
      { key: { tokenHash: 1 }, unique: true },
      // Lookup of a rotated-out token during its 60 s grace window.
      { key: { previousTokenHash: 1 }, partialFilterExpression: { previousTokenHash: { $type: "string" } } },
      { key: { userId: 1 } },
      { key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    ],
    [C.passwordResets]: [
      { key: { tokenHash: 1 }, unique: true },
      { key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    ],
    [C.games]: [
      { key: { slug: 1 }, unique: true },
      { key: { status: 1, publishAt: 1 } },
      { key: { status: 1, categoryId: 1, "stats.plays": -1 } },
      { key: { status: 1, tagIds: 1 } },
      { key: { status: 1, "stats.plays": -1 } },
      { key: { status: 1, publishedAt: -1 } },
      { key: { status: 1, editorialPriority: -1 } },
      { key: { status: 1, title: 1 } },
      { key: { "flags.trending": 1, status: 1 } },
      { key: { "flags.featured": 1, status: 1 } },
    ],
    [C.gamePackages]: [{ key: { gameId: 1, createdAt: -1 } }, { key: { sha256: 1 } }],
    [C.categories]: [{ key: { slug: 1 }, unique: true }, { key: { visible: 1, order: 1 } }],
    [C.tags]: [{ key: { slug: 1 }, unique: true }],
    [C.collections]: [{ key: { slug: 1 }, unique: true }, { key: { visible: 1, order: 1 } }],
    [C.homepageConfigs]: [{ key: { status: 1, version: -1 } }, { key: { status: 1, publishAt: 1 } }],
    [C.banners]: [{ key: { active: 1, startsAt: 1, endsAt: 1 } }],
    [C.staticPages]: [{ key: { slug: 1 }, unique: true }],
    [C.menus]: [{ key: { key: 1 }, unique: true }],
    [C.reviews]: [
      { key: { gameId: 1, anonIdHash: 1 }, unique: true },
      { key: { gameId: 1, status: 1, createdAt: -1 } },
      { key: { status: 1, createdAt: -1 } },
    ],
    [C.reports]: [{ key: { status: 1, createdAt: -1 } }, { key: { gameId: 1 } }],
    [C.anonSessions]: [
      { key: { anonIdHash: 1 }, unique: true },
      { key: { lastSeenAt: 1 }, expireAfterSeconds: retentionSeconds },
    ],
    [C.scoreSessions]: [
      { key: { nonce: 1 }, unique: true },
      { key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    ],
    [C.leaderboard]: [
      { key: { sessionNonce: 1 }, unique: true },
      { key: { gameId: 1, status: 1, score: -1 } },
      { key: { status: 1, createdAt: -1 } },
      { key: { gameId: 1, anonIdHash: 1 } },
    ],
    [C.achievements]: [{ key: { gameId: 1, achievementId: 1, anonIdHash: 1 }, unique: true }],
    [C.analyticsEvents]: [
      { key: { eventId: 1 }, unique: true },
      { key: { createdAt: 1 }, expireAfterSeconds: retentionSeconds },
      { key: { name: 1, createdAt: -1 } },
    ],
    [C.analyticsDaily]: [
      { key: { day: 1, name: 1, gameId: 1, categoryId: 1 }, unique: true },
      { key: { name: 1, day: -1 } },
      { key: { gameId: 1, day: -1 } },
    ],
    [C.analyticsVisitors]: [
      { key: { day: 1, anonIdHash: 1 }, unique: true },
      { key: { createdAt: 1 }, expireAfterSeconds: 400 * 86400 },
    ],
    [C.adPlacements]: [{ key: { key: 1 }, unique: true }],
    [C.settings]: [{ key: { key: 1 }, unique: true }],
    [C.media]: [{ key: { createdAt: -1 } }, { key: { key: 1 }, unique: true }],
    [C.elevationGrants]: [
      { key: { userId: 1, status: 1, requestedAt: -1 } },
      { key: { sessionId: 1, status: 1 } },
      { key: { status: 1, requestedAt: -1 } },
      { key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    ],
    [C.securityEvents]: [
      { key: { createdAt: 1 }, expireAfterSeconds: 90 * 86400 },
      { key: { type: 1, createdAt: -1 } },
      { key: { ipHash: 1, createdAt: -1 } },
    ],
    [C.securityAlerts]: [
      { key: { status: 1, lastSeenAt: -1 } },
      // One open/acknowledged alert per rule+subject: makes concurrent upserts race-free.
      { key: { rule: 1, subject: 1 }, unique: true, partialFilterExpression: { status: { $in: ["open", "acknowledged"] } } },
    ],
    [C.players]: [{ key: { nameKey: 1 }, unique: true }, { key: { lastSeenAt: 1 } }],
    [C.playerSessions]: [{ key: { tokenHash: 1 }, unique: true }, { key: { playerId: 1, lastSeenAt: -1 } }, { key: { expiresAt: 1 }, expireAfterSeconds: 0 }],
    [C.playerSaves]: [{ key: { playerId: 1, slug: 1 }, unique: true }],
    [C.ipBlocks]: [{ key: { ipHash: 1 }, unique: true }, { key: { expiresAt: 1 }, expireAfterSeconds: 0 }],
    [C.auditLogs]: [{ key: { seq: 1 }, name: "seq_unique", unique: true, partialFilterExpression: { seq: { $gt: 0 } } }, { key: { createdAt: -1 } }, { key: { action: 1, createdAt: -1 } }, { key: { actorId: 1, createdAt: -1 } }],
  };
}

export async function ensureIndexes(): Promise<string[]> {
  const database = await db();
  const created: string[] = [];
  for (const [name, specs] of Object.entries(indexPlan())) {
    const existing = await database.listCollections({ name }).toArray();
    if (existing.length === 0) await database.createCollection(name);
    for (const spec of specs) {
      const n = await database.collection(name).createIndex(spec.key, {
        // Omit unset options: the driver serializes `undefined` as null, which the server rejects.
        ...(spec.unique !== undefined ? { unique: spec.unique } : {}),
        ...(spec.expireAfterSeconds !== undefined ? { expireAfterSeconds: spec.expireAfterSeconds } : {}),
        ...(spec.partialFilterExpression ? { partialFilterExpression: spec.partialFilterExpression } : {}),
        ...(spec.name ? { name: spec.name } : {}),
      });
      created.push(`${name}.${n}`);
    }
  }
  return created;
}
