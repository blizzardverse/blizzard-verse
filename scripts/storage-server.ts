/**
 * DEV ONLY static server for local object storage.
 *
 *   http://127.0.0.1:3100/games/**  -> <STORAGE_LOCAL_DIR>/games/**
 *   http://127.0.0.1:3100/media/**  -> <STORAGE_LOCAL_DIR>/media/**
 *
 * It runs on a different origin than the app so games are cross-origin even
 * in development. Production serves the same keys from a CDN/bucket with the
 * same headers (see docs). Refuses to start with NODE_ENV=production.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createReadStream, existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { contentTypeFor, isSafeKey, IMMUTABLE_CACHE } from "../src/server/storage/keys";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

if (process.env.NODE_ENV === "production") {
  console.error("storage-server is a development tool and refuses to run with NODE_ENV=production.");
  process.exit(1);
}

const HOST = "127.0.0.1";
const PORT = Number(process.env.STORAGE_SERVER_PORT ?? 3100);
const ROOT = resolve(process.env.STORAGE_LOCAL_DIR ?? ".storage");
const APP_ORIGIN = (() => {
  try {
    return new URL(process.env.APP_URL ?? "http://localhost:3000").origin;
  } catch {
    return "http://localhost:3000";
  }
})();

const GAME_CSP = [
  "default-src 'self' 'unsafe-inline' data: blob:",
  "connect-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  `frame-ancestors ${APP_ORIGIN}`,
].join("; ");

export function resolveRequestPath(rawUrl: string): { area: "games" | "media"; file: string } | null {
  let pathname: string;
  try {
    pathname = new URL(rawUrl, "http://localhost").pathname;
  } catch {
    return null;
  }
  const m = /^\/(games|media)\/(.+)$/.exec(pathname);
  if (!m || !m[1] || !m[2]) return null;
  const area = m[1] === "games" ? "games" : "media";
  let rel: string;
  try {
    rel = m[2].split("/").map((s) => decodeURIComponent(s)).join("/");
  } catch {
    return null;
  }
  const key = `${area}/${rel}`;
  if (!isSafeKey(key)) return null;
  const file = resolve(ROOT, key);
  const areaRoot = resolve(ROOT, area);
  if (!file.startsWith(areaRoot + sep)) return null;
  return { area, file };
}

function send(res: ServerResponse, status: number, text: string): void {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" });
  res.end(text);
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return send(res, 405, "Method not allowed");
  }
  const target = resolveRequestPath(req.url ?? "/");
  if (!target) return send(res, 404, "Not found");
  let size: number;
  try {
    const st = await stat(target.file);
    if (!st.isFile()) return send(res, 404, "Not found");
    size = st.size;
  } catch {
    return send(res, 404, "Not found");
  }
  const headers: Record<string, string> = {
    "Content-Type": contentTypeFor(target.file),
    "Content-Length": String(size),
    "Cache-Control": IMMUTABLE_CACHE,
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "Referrer-Policy": "no-referrer",
  };
  if (target.area === "games") {
    headers["Content-Security-Policy"] = GAME_CSP;
    // Sandboxed (opaque-origin) games fetch their own assets cross-origin.
    headers["Access-Control-Allow-Origin"] = "*";
    headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=(), usb=()";
  } else {
    headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
  }
  res.writeHead(200, headers);
  if (req.method === "HEAD") return void res.end();
  createReadStream(target.file).on("error", () => res.destroy()).pipe(res);
}

const server = createServer((req, res) => {
  handle(req, res).catch(() => {
    if (!res.headersSent) send(res, 500, "Internal error");
    else res.destroy();
  });
});

server.listen(PORT, HOST, () => {
  console.log(`storage-server (dev only) serving ${ROOT} at http://${HOST}:${PORT}/games and /media (frame-ancestors ${APP_ORIGIN})`);
});
