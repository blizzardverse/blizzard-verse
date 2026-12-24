/**
 * The player's account in the browser, and the saved games that follow the player from device to device.
 *
 * A game always saves in the browser first; that never waits for the network. Signed in, the save also goes to
 * the account a few seconds later. Before a game starts, the newer of the two is taken. The sign-in itself is an
 * HttpOnly cookie, which no script can read: this file only remembers the name, so the page can show it at once.
 */
import { ApiClientError, apiFetch } from "./api";
import { createStore, readGameSave, removeGameSaves, writeGameSave } from "./storage";

export interface Account { name: string; since: string }
export interface CloudSave { slug: string; data: unknown; at: number }
interface Stamp { /** When this browser saved it. */ at: number; /** The account has it. */ sent: boolean }
interface Book {
  who: Account | null;
  /** Whose progress lies in this browser. Stays when a sign-in runs out, so the same player can carry on. */
  owner: string | null;
  games: Record<string, Stamp>;
}

const EMPTY: Book = { who: null, owner: null, games: {} };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isAccount = (v: unknown): v is Account => isObj(v) && typeof v.name === "string" && v.name.length <= 80 && typeof v.since === "string";
function parseBook(v: unknown): Book | null {
  if (!isObj(v)) return null;
  const games: Record<string, Stamp> = {};
  if (isObj(v.games)) for (const [slug, s] of Object.entries(v.games)) if (isObj(s) && typeof s.at === "number") games[slug] = { at: s.at, sent: s.sent === true };
  return { who: isAccount(v.who) ? { name: v.who.name, since: v.who.since } : null, owner: typeof v.owner === "string" ? v.owner : null, games };
}

export const accountStore = createStore<Book>("player", parseBook, EMPTY);
export const signedIn = (): boolean => accountStore.get().who !== null;

const stamp = (slug: string, s: Stamp) => accountStore.update((b) => ({ ...b, games: { ...b.games, [slug]: s } }));
const url = (slug: string) => `/api/v1/player/saves/${encodeURIComponent(slug)}`;

/* ---------- which of two saves counts ---------- */

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
/** The newer save counts, but a best score is never lost. */
export function join(newer: unknown, older: unknown): { data: unknown; changed: boolean } {
  if (!isObj(newer) || !isObj(older) || num(older.best) <= num(newer.best)) return { data: newer, changed: false };
  return { data: { ...newer, best: older.best }, changed: true };
}

/* ---------- sending ---------- */

const WAIT_MS = 4000;
const timers = new Map<string, number>();

async function send(slug: string, last = false): Promise<void> {
  const book = accountStore.get(), s = book.games[slug], data = readGameSave(slug);
  if (!book.who || !s || s.sent || !isObj(data)) return;
  // `keepalive` lets the last save go out while the page is closing
  const r = await apiFetch<{ kept: boolean }>(url(slug), { method: "PUT", json: { data, at: s.at }, ...(last ? { keepalive: true } : {}) });
  if (accountStore.get().games[slug]?.at !== s.at) return; // saved again in the meantime
  stamp(slug, { at: s.at, sent: true });
  if (!r.kept) await pull(slug); // another device was faster: take what it saved
}

/** The sign-in has ended (a new password elsewhere, half a year away): the page must stop saying it is there. */
function ended(err: unknown): boolean {
  if (!(err instanceof ApiClientError) || err.status !== 401) return false;
  accountStore.update((b) => ({ ...b, who: null }));
  return true;
}

/** The account gets it after a short pause, so a busy game doesn't send every second. What fails is tried again with the next save or visit. */
function sendSoon(slug: string, at: number): void {
  stamp(slug, { at, sent: false });
  if (!signedIn() || timers.has(slug)) return;
  timers.set(slug, window.setTimeout(() => { timers.delete(slug); void send(slug).catch(ended); }, WAIT_MS));
}

/** A game has just saved in this browser. */
export function savedHere(slug: string, now = Date.now()): void {
  const book = accountStore.get();
  if (book.owner) sendSoon(slug, Math.max(now, (book.games[slug]?.at ?? 0) + 1));
}

/** Everything that still waits goes now. Throws when the server can't be reached. */
export async function flush(last = false): Promise<void> {
  for (const t of timers.values()) window.clearTimeout(t);
  timers.clear();
  for (const [slug, s] of Object.entries(accountStore.get().games)) if (!s.sent) await send(slug, last);
}

/* ---------- fetching ---------- */

/** Puts the account's save and this browser's together: here, and in the account when it knows less. */
function settle(remote: CloudSave): void {
  const here = readGameSave(remote.slug), at = accountStore.get().games[remote.slug]?.at ?? 0;
  const mine = here !== null && at > remote.at;
  const both = mine ? join(here, remote.data) : join(remote.data, here);
  if (!mine || both.changed) writeGameSave(remote.slug, both.data);
  if (mine || both.changed) sendSoon(remote.slug, Math.max(at, remote.at) + (both.changed ? 1 : 0));
  else stamp(remote.slug, { at: remote.at, sent: true });
}

async function pull(slug: string): Promise<void> {
  const { save } = await apiFetch<{ save: CloudSave | null }>(url(slug));
  if (save) settle(save);
  else if (readGameSave(slug) !== null) savedHere(slug);
}

/** Before a game starts: the newest progress, from wherever it is. Never fails, and never keeps the player waiting for long. */
export async function freshen(slug: string, patience = 2500): Promise<void> {
  if (!signedIn()) return;
  await Promise.race([pull(slug).catch(ended), new Promise((r) => window.setTimeout(r, patience))]);
}

/* ---------- signing in and out ---------- */

/** After a sign-in: brings the progress in this browser and the account together. */
async function adopt(who: Account, slugs: readonly string[]): Promise<void> {
  const before = accountStore.get(), mine = before.owner === null, same = before.owner === who.name;
  const { items } = await apiFetch<{ items: CloudSave[] }>("/api/v1/player/saves");
  if (!mine && !same) removeGameSaves(slugs); // somebody else's games
  accountStore.set({ who, owner: who.name, games: same ? before.games : {} });
  const known = new Set(items.map((i) => i.slug));
  for (const i of items) settle(i); // played without an account until now: the account's progress stays, best scores are kept
  for (const slug of slugs) if (!known.has(slug) && readGameSave(slug) !== null) savedHere(slug);
  await flush().catch(ended);
}

const post = <T>(path: string, json: unknown) => apiFetch<T>(`/api/v1/player${path}`, { method: "POST", json });

export async function signIn(name: string, password: string, slugs: readonly string[]): Promise<Account> {
  const { player } = await post<{ player: Account }>("/session", { name, password });
  await adopt(player, slugs);
  return player;
}

/** Returns the recovery code. It is shown once; the server only keeps a scrambled copy. */
export async function signUp(name: string, password: string, slugs: readonly string[]): Promise<string> {
  const r = await post<{ player: Account; code: string }>("", { name, password });
  await adopt(r.player, slugs);
  return r.code;
}

/** Lost password: the recovery code sets a new one and is replaced by a new code. */
export async function recover(name: string, code: string, next: string, slugs: readonly string[]): Promise<string> {
  const r = await post<{ player: Account; code: string }>("/password", { name, code, next });
  await adopt(r.player, slugs);
  return r.code;
}

export const changePassword = (current: string, next: string): Promise<unknown> => post("/password", { current, next });

/** This browser forgets the player and the player's games; they stay in the account. */
function forget(slugs: readonly string[]): void {
  for (const t of timers.values()) window.clearTimeout(t);
  timers.clear();
  removeGameSaves(slugs);
  accountStore.set(EMPTY);
}

/** Sends what is still waiting, then signs out. With `anyway` it doesn't insist on the first part. */
export async function signOut(slugs: readonly string[], anyway = false): Promise<void> {
  try { await flush(); } catch (err) { if (!anyway && !ended(err)) throw err; }
  await apiFetch("/api/v1/player/session", { method: "DELETE" }).catch((err: unknown) => { if (!anyway) throw err; });
  forget(slugs);
}

/** Deletes the account for good. The games in this browser stay, as they were before there was an account. */
export async function removeAccount(password: string): Promise<void> {
  await apiFetch("/api/v1/player", { method: "DELETE", json: { password } });
  for (const t of timers.values()) window.clearTimeout(t);
  timers.clear();
  accountStore.set(EMPTY);
}
