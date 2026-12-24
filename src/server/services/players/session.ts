import "server-only";
import { ObjectId } from "mongodb";
import { cookies } from "next/headers";
import { secureCookies } from "@/config/env";
import { cols } from "@/server/db/collections";
import { ApiError } from "@/server/http/errors";
import type { PlayerDoc, PlayerSessionDoc } from "@/server/models/types";
import { randomToken, sha256 } from "@/server/security/crypto";

/**
 * Sign-ins of players. The cookie holds an opaque random token, the database only its SHA-256.
 * A player stays signed in for half a year of not coming back; every visit starts the count anew.
 * Nothing here opens the admin: other cookie, other collection, other password.
 */
const DAY = 86_400_000;
export const STAY_MS = 180 * DAY;
const TOUCH_MS = DAY / 2;
/** Phones, tablets, a shared computer: enough for everyone, and old ones make room for new ones. */
export const MAX_SESSIONS = 10;

export const playerCookieName = (): string => (secureCookies() ? "__Host-bv_player" : "bv_player");
const base = () => ({ httpOnly: true, sameSite: "lax" as const, path: "/", secure: secureCookies() });

export async function openSession(playerId: ObjectId, now = new Date()): Promise<void> {
  const token = randomToken(32), sessions = await cols.playerSessions();
  await sessions.insertOne({ _id: new ObjectId(), tokenHash: sha256(token), playerId, createdAt: now, lastSeenAt: now, expiresAt: new Date(now.getTime() + STAY_MS) });
  const old = await sessions.find({ playerId }, { projection: { _id: 1 }, sort: { lastSeenAt: -1 } }).skip(MAX_SESSIONS).limit(50).toArray();
  if (old.length) await sessions.deleteMany({ _id: { $in: old.map((s) => s._id) } });
  (await cookies()).set(playerCookieName(), token, { ...base(), maxAge: STAY_MS / 1000 });
}

export async function clearPlayerCookie(): Promise<void> {
  (await cookies()).set(playerCookieName(), "", { ...base(), maxAge: 0 });
}

export interface Signed { player: PlayerDoc; session: PlayerSessionDoc }

/** Who is signed in on this browser, or null. */
export async function readPlayer(now = new Date()): Promise<Signed | null> {
  const token = (await cookies()).get(playerCookieName())?.value;
  if (!token || token.length > 128) return null;
  const sessions = await cols.playerSessions(), session = await sessions.findOne({ tokenHash: sha256(token) });
  if (!session || session.expiresAt <= now) return null;
  const players = await cols.players(), player = await players.findOne({ _id: session.playerId });
  if (!player || session.createdAt < player.passwordChangedAt) { await sessions.deleteOne({ _id: session._id }); return null; }
  if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_MS) {
    await sessions.updateOne({ _id: session._id }, { $set: { lastSeenAt: now, expiresAt: new Date(now.getTime() + STAY_MS) } });
    await players.updateOne({ _id: player._id }, { $set: { lastSeenAt: now } });
    (await cookies()).set(playerCookieName(), token, { ...base(), maxAge: STAY_MS / 1000 });
  }
  return { player, session };
}

export async function requirePlayer(): Promise<Signed> {
  const p = await readPlayer();
  if (!p) throw new ApiError("unauthorized", "Please sign in.");
  return p;
}

export async function closeSession(id: ObjectId): Promise<void> {
  await (await cols.playerSessions()).deleteOne({ _id: id });
}

export async function closeAllSessions(playerId: ObjectId): Promise<void> {
  await (await cols.playerSessions()).deleteMany({ playerId });
}
