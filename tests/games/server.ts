/**
 * Static files for the browser tests: the built-in games exactly as the site serves them
 * (public/play with its content security policy), the sample package and the test hosts.
 *   pnpm exec tsx tests/games/server.ts 8090
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PLAY_CSP } from "../../src/server/security/headers";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const port = Number(process.argv[2] ?? 8090);
const TYPES: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript", css: "text/css", json: "application/json", glb: "model/gltf-binary", webp: "image/webp", mp3: "audio/mpeg", woff2: "font/woff2" };

function resolve(url: string): string | null {
  const p = decodeURIComponent(url);
  const base = p.startsWith("/play/") ? path.join(root, "public") : root;
  let file = path.normalize(path.join(base, p));
  if (!file.startsWith(base + path.sep) || file.includes(`${path.sep}.`)) return null;
  if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, "index.html");
  // Packages get the current SDK copied in when they are zipped; do the same here.
  if (!existsSync(file) && path.basename(file) === "bv-sdk.js") file = path.join(root, "games/_sdk/bv-sdk.js");
  return existsSync(file) ? file : null;
}

createServer((req, res) => {
  const { pathname } = new URL(req.url ?? "/", "http://localhost");
  const file = resolve(pathname);
  if (!file) { res.writeHead(404).end(); return; }
  res.writeHead(200, {
    "Content-Type": TYPES[file.split(".").pop() ?? ""] ?? "application/octet-stream",
    "Cache-Control": "no-store",
    ...(pathname.startsWith("/play/") ? { "Content-Security-Policy": PLAY_CSP } : { "Access-Control-Allow-Origin": "*" }),
  });
  createReadStream(file).pipe(res);
}).listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${port}`));
