import "server-only";
import { randomBytes } from "node:crypto";
import { MongoServerError, ObjectId } from "mongodb";
import { z } from "zod";
import { NAME_MAX, PASS_MAX, codeFrom, nameKey, nameProblem, passProblem, tidyCode, tidyName } from "@/lib/player-rules";
import { cols } from "@/server/db/collections";
import { ApiError } from "@/server/http/errors";
import type { PlayerDoc } from "@/server/models/types";
import { anonHash, safeEqual } from "@/server/security/crypto";
import { dummyPasswordHash, hashPassword, verifyPassword } from "@/server/security/password";
import { enforce, resetLimit } from "@/server/security/rate-limit";
import { assertNoBackoff, clearFailures, recordFailure, trackCredentialAttempt } from "@/server/services/auth/attempts";
import { isCommonPassword } from "@/server/services/auth/password-policy";
import { clearPlayerCookie, closeAllSessions, openSession, readPlayer } from "./session";

export { clearPlayerCookie, closeSession, readPlayer, requirePlayer } from "./session";

/** What the browser may know about an account. */
export interface PlayerDTO { name: string; since: string }
export const toPlayer = (p: PlayerDoc): PlayerDTO => ({ name: p.name, since: p.createdAt.toISOString() });

const name = z.string().max(NAME_MAX * 4), pass = z.string().min(1).max(PASS_MAX + 56), code = z.string().max(80);
export const signUpSchema = z.strictObject({ name, password: pass });
export const signInSchema = z.strictObject({ name, password: pass });
/** Either signed in with the current password, or by name with the recovery code. */
export const newPasswordSchema = z.union([z.strictObject({ current: pass, next: pass }), z.strictObject({ name, code, next: pass })]);
export const removeSchema = z.strictObject({ password: pass });

const WRONG = "That name and password don't belong together.";
const accountId = (key: string) => anonHash(`player:${key}`);
const hashCode = (c: string) => anonHash(`player-code:${tidyCode(c)}`);

function newCode(): string {
  for (;;) { const c = codeFrom(randomBytes(64)); if (c) return c; }
}

function assertPassword(password: string, playerName: string, field: string): void {
  const problem = passProblem(password, playerName) ?? (isCommonPassword(password) ? "Too many people use that one. Pick something only you would think of." : null);
  if (problem) throw new ApiError("validation_failed", problem, { [field]: problem });
}

/** Makes an account and signs this browser in. The recovery code is shown once and never again. */
export async function signUp(input: z.infer<typeof signUpSchema>, ipHash: string): Promise<{ player: PlayerDTO; code: string }> {
  const shown = tidyName(input.name), problem = nameProblem(shown);
  if (problem) throw new ApiError("validation_failed", problem, { name: problem });
  assertPassword(input.password, shown, "password");
  await enforce("auth.player.signup", ipHash);
  const now = new Date(), secret = newCode(), key = nameKey(shown), taken = () => new ApiError("conflict", "That name is taken.", { name: "That name is taken. Try another one." });
  if (await (await cols.players()).findOne({ nameKey: key }, { projection: { _id: 1 } })) throw taken(); // the unique index below settles a tie
  const doc: PlayerDoc = { _id: new ObjectId(), name: shown, nameKey: key, passwordHash: await hashPassword(input.password), codeHash: hashCode(secret), createdAt: now, lastSeenAt: now, passwordChangedAt: now };
  try {
    await (await cols.players()).insertOne(doc);
  } catch (err) {
    if (err instanceof MongoServerError && err.code === 11000) throw taken();
    throw err;
  }
  await openSession(doc._id, new Date(now.getTime() + 1));
  return { player: toPlayer(doc), code: secret };
}

/** The same answer and the same time whether the name exists or not. */
async function check(playerName: string, ipHash: string, proof: (p: PlayerDoc | null) => Promise<boolean>): Promise<PlayerDoc> {
  const key = nameKey(playerName), id = accountId(key);
  await enforce("auth.player.ip", ipHash);
  await enforce("auth.player.account", id);
  await assertNoBackoff(id);
  await trackCredentialAttempt(ipHash, id);
  const player = key ? await (await cols.players()).findOne({ nameKey: key }) : null;
  if (!(await proof(player)) || !player) { await recordFailure(id); throw new ApiError("unauthorized", WRONG); }
  await clearFailures(id);
  await resetLimit("auth.player.account", id);
  return player;
}

export async function signIn(input: z.infer<typeof signInSchema>, ipHash: string): Promise<PlayerDTO> {
  const player = await check(input.name, ipHash, async (p) => verifyPassword(p?.passwordHash ?? (await dummyPasswordHash()), input.password));
  await openSession(player._id);
  await (await cols.players()).updateOne({ _id: player._id }, { $set: { lastSeenAt: new Date() } });
  return toPlayer(player);
}

/** Sets a new password. All other devices are signed out; a used recovery code is replaced by a new one. */
export async function newPassword(input: z.infer<typeof newPasswordSchema>, ipHash: string): Promise<{ player: PlayerDTO; code?: string }> {
  let player: PlayerDoc, fresh: string | undefined;
  if ("current" in input) {
    const signed = await readPlayer();
    if (!signed) throw new ApiError("unauthorized", "Please sign in.");
    player = signed.player;
    await enforce("auth.player.account", accountId(player.nameKey));
    if (!(await verifyPassword(player.passwordHash, input.current))) throw new ApiError("validation_failed", "That is not your current password.", { current: "That is not your current password." });
  } else {
    const given = hashCode(input.code);
    player = await check(input.name, ipHash, async (p) => { await verifyPassword(await dummyPasswordHash(), "x"); return !!p && safeEqual(p.codeHash, given); });
    fresh = newCode();
  }
  assertPassword(input.next, player.name, "next");
  const now = new Date();
  await (await cols.players()).updateOne({ _id: player._id }, { $set: { passwordHash: await hashPassword(input.next), passwordChangedAt: now, lastSeenAt: now, ...(fresh ? { codeHash: hashCode(fresh) } : {}) } });
  await closeAllSessions(player._id);
  await openSession(player._id, new Date(now.getTime() + 1));
  return { player: toPlayer(player), ...(fresh ? { code: fresh } : {}) };
}

/** Deletes the account, its sign-ins and every saved game. There is no way back. */
export async function removePlayer(password: string): Promise<void> {
  const signed = await readPlayer();
  if (!signed) throw new ApiError("unauthorized", "Please sign in.");
  await enforce("auth.player.account", accountId(signed.player.nameKey));
  if (!(await verifyPassword(signed.player.passwordHash, password))) throw new ApiError("validation_failed", "That is not your password.", { password: "That is not your password." });
  await erase([signed.player._id]);
  await clearPlayerCookie();
}

async function erase(ids: ObjectId[]): Promise<void> {
  if (!ids.length) return;
  await (await cols.playerSaves()).deleteMany({ playerId: { $in: ids } });
  await (await cols.playerSessions()).deleteMany({ playerId: { $in: ids } });
  await (await cols.players()).deleteMany({ _id: { $in: ids } });
}

/** Accounts nobody has opened for two years go, with everything in them. */
export const FORGET_DAYS = 730;
export async function forgetIdlePlayers(now = new Date()): Promise<{ removed: number }> {
  const old = await (await cols.players()).find({ lastSeenAt: { $lt: new Date(now.getTime() - FORGET_DAYS * 86_400_000) } }, { projection: { _id: 1 } }).limit(500).toArray();
  await erase(old.map((p) => p._id));
  return { removed: old.length };
}
