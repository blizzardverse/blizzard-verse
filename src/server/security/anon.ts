import "server-only";
import { cookies } from "next/headers";
import { randomUUID } from "node:crypto";
import { secureCookies } from "@/config/env";
import { anonHash } from "./crypto";

/**
 * Anonymous player identity: a random opaque UUID in an HttpOnly cookie.
 * It carries no personal data; the server only ever stores a salted hash of
 * it. Used for rating/report dedupe, score sessions and analytics uniques.
 */
const COOKIE = "bv_anon";
const MAX_AGE = 365 * 24 * 60 * 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Returns the hashed anon id, issuing a cookie when absent (route handlers only). */
export async function anonIdentity(): Promise<{ anonIdHash: string; isNew: boolean }> {
  const jar = await cookies();
  let id = jar.get(COOKIE)?.value;
  let isNew = false;
  if (!id || !UUID.test(id)) {
    id = randomUUID();
    isNew = true;
    jar.set(COOKIE, id, { httpOnly: true, secure: secureCookies(), sameSite: "lax", path: "/", maxAge: MAX_AGE });
  }
  return { anonIdHash: anonHash(`anon:${id}`), isNew };
}
