/**
 * Bundles every game in games/src/<slug> into public/play/<slug>.
 *   node scripts/build-games.mjs            production build (runs before `next build`)
 *   node scripts/build-games.mjs --only a,b just these games, --dev for readable output
 * three.js and the engine land in shared chunks, so the second game a visitor opens loads fast.
 */
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), src = path.join(root, "games/src"), out = path.join(root, "public/play");
const args = process.argv.slice(2), dev = args.includes("--dev"), only = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;
const slugs = readdirSync(src).filter((d) => existsSync(path.join(src, d, "game.ts")) && (!only || only.includes(d)));

const hash = createHash("sha256"), files = [];
const walk = (d) => { for (const f of readdirSync(d).sort()) { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p); else files.push(p); } };
walk(path.join(root, "games/assets")); walk(path.join(root, "games/engine/assets")); for (const f of files) hash.update(f.slice(root.length)).update(readFileSync(f));
const version = hash.digest("hex").slice(0, 10);

if (!only) rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, "_a"), { recursive: true });
cpSync(path.join(root, "games/assets"), path.join(out, "_a"), { recursive: true }); cpSync(path.join(root, "games/engine/assets"), path.join(out, "_a"), { recursive: true });

const res = await build({
  entryPoints: Object.fromEntries(slugs.map((s) => [`${s}/game`, path.join(src, s, "game.ts")])), outdir: out, bundle: true, format: "esm", splitting: true, target: ["es2021", "safari15"], minify: !dev, sourcemap: false, legalComments: "none",
  chunkNames: "_a/js/[name]-[hash]", loader: { ".glsl": "text" }, external: ["../_a/*"], alias: { "@engine": path.join(root, "games/engine/game.ts") }, define: { __ASSETS__: JSON.stringify(version) }, metafile: true, logLevel: "warning",
});
const page = readFileSync(path.join(root, "games/engine/page.html"), "utf8"), esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const outputs = Object.keys(res.metafile.outputs);
for (const s of slugs) {
  const m = JSON.parse(readFileSync(path.join(src, s, "manifest.json"), "utf8")), bg = m.palette?.bg ?? "#101a2c"; if (!/^#[0-9a-f]{6}$/i.test(bg)) throw new Error(`${s}: palette.bg must be a #rrggbb colour`);
  const own = outputs.find((k) => k.endsWith(`/${s}/game.js`)), chunks = res.metafile.outputs[own].imports.filter((i) => i.kind === "import-statement").map((i) => i.path.split("public/play/")[1]);
  const preload = chunks.map((c) => ['<link rel="modulepreload" crossorigin href="../', esc(c), '">'].join("")).join("\n");
  writeFileSync(path.join(out, s, "index.html"), page.replace("{{title}}", () => esc(m.title)).replace("{{bg}}", () => bg).replace("{{preload}}", () => preload));
}
const kb = (n) => `${(n / 1024).toFixed(0)} KB`, outs = Object.entries(res.metafile.outputs), chunks = outs.filter(([k]) => k.includes("/_a/js/")).reduce((a, [, v]) => a + v.bytes, 0);
console.log(`${slugs.length} games built, shared code ${kb(chunks)}, assets v${version}`); if (dev || args.includes("--sizes")) for (const s of slugs) console.log(`  ${s.padEnd(20)} ${kb(outs.find(([k]) => k.endsWith(`/${s}/game.js`))[1].bytes)}`);
