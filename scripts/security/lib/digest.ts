/**
 * HTTP Digest authentication (RFC 7616 / RFC 2617), used for the MongoDB Atlas
 * Admin API programmatic keys. Pure functions; node:crypto only.
 */
import { createHash, randomBytes } from "node:crypto";

export interface DigestChallenge {
  realm: string;
  nonce: string;
  qop?: string;
  opaque?: string;
  algorithm: "MD5" | "MD5-sess" | "SHA-256" | "SHA-256-sess";
}

/** Parses the Digest challenge out of a WWW-Authenticate header value; null if absent/unsupported. */
export function parseDigestChallenge(header: string | null): DigestChallenge | null {
  if (!header) return null;
  const idx = header.search(/digest\s/i);
  if (idx < 0) return null;
  const params: Record<string, string> = {};
  const re = /([a-zA-Z0-9_-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,]+))/g;
  for (const m of header.slice(idx + 6).matchAll(re)) {
    const key = (m[1] ?? "").toLowerCase();
    params[key] = m[2] !== undefined ? m[2].replace(/\\(.)/g, "$1") : (m[3] ?? "");
  }
  const realm = params.realm;
  const nonce = params.nonce;
  if (realm === undefined || !nonce) return null;
  const alg = (params.algorithm ?? "MD5").toUpperCase();
  const algorithm = alg === "MD5" ? "MD5" : alg === "MD5-SESS" ? "MD5-sess" : alg === "SHA-256" ? "SHA-256" : alg === "SHA-256-SESS" ? "SHA-256-sess" : null;
  if (!algorithm) return null;
  return { realm, nonce, qop: params.qop, opaque: params.opaque, algorithm };
}

function h(alg: DigestChallenge["algorithm"], s: string): string {
  return createHash(alg.startsWith("SHA-256") ? "sha256" : "md5").update(s, "utf8").digest("hex");
}

export interface DigestParams {
  username: string;
  password: string;
  method: string;
  /** Request-target: path + query, exactly as sent. */
  uri: string;
  nc?: number;
  cnonce?: string;
}

/** Builds the `Authorization: Digest …` header value. Only qop=auth (or legacy no-qop) is supported. */
export function digestAuthorization(ch: DigestChallenge, p: DigestParams): string {
  const qopList = (ch.qop ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (qopList.length > 0 && !qopList.includes("auth")) throw new Error(`unsupported digest qop: ${ch.qop}`);
  const qop = qopList.length > 0 ? "auth" : undefined;
  const nc = (p.nc ?? 1).toString(16).padStart(8, "0");
  const cnonce = p.cnonce ?? randomBytes(16).toString("hex");
  let ha1 = h(ch.algorithm, `${p.username}:${ch.realm}:${p.password}`);
  if (ch.algorithm.endsWith("-sess")) ha1 = h(ch.algorithm, `${ha1}:${ch.nonce}:${cnonce}`);
  const ha2 = h(ch.algorithm, `${p.method.toUpperCase()}:${p.uri}`);
  const response = qop ? h(ch.algorithm, `${ha1}:${ch.nonce}:${nc}:${cnonce}:${qop}:${ha2}`) : h(ch.algorithm, `${ha1}:${ch.nonce}:${ha2}`);
  const q = (s: string) => `"${s.replace(/(["\\])/g, "\\$1")}"`;
  const parts = [`username=${q(p.username)}`, `realm=${q(ch.realm)}`, `nonce=${q(ch.nonce)}`, `uri=${q(p.uri)}`, `algorithm=${ch.algorithm}`, `response=${q(response)}`];
  if (qop) parts.push(`qop=${qop}`, `nc=${nc}`, `cnonce=${q(cnonce)}`);
  if (ch.opaque !== undefined) parts.push(`opaque=${q(ch.opaque)}`);
  return `Digest ${parts.join(", ")}`;
}
