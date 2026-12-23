/**
 * Bundles every game in games/src/<slug> into public/play/<slug>.
 *   node scripts/build-games.mjs            production build (runs before `next build`)
 *   node scripts/build-games.mjs --only a,b just these games, --dev for readable output
 * three.js and the engine land in shared chunks, so the second game a visitor opens loads fast.
 */
import { build, transform } from "esbuild";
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

/** A file in the shared folder whose name changes with its content, so browsers may keep it for a year. */
const js = path.join(out, "_a/js"); mkdirSync(js, { recursive: true });
const stamped = (name, ext, text) => { const f = `${name}-${createHash("sha256").update(text).digest("hex").slice(0, 8)}.${ext}`; writeFileSync(path.join(js, f), text); return `_a/js/${f}`; };

const res = await build({
  entryPoints: Object.fromEntries(slugs.map((s) => [s, path.join(src, s, "game.ts")])), outdir: out, entryNames: "_a/js/[name]-[hash]", chunkNames: "_a/js/[name]-[hash]", bundle: true, format: "esm", splitting: true, target: ["es2021", "safari15"], minify: !dev, sourcemap: false, legalComments: "none",
  loader: { ".glsl": "text" }, external: ["../*.woff2"], alias: { "@engine": path.join(root, "games/engine/game.ts") }, define: { __ASSETS__: JSON.stringify(version) }, metafile: true, logLevel: "warning",
});
const page = readFileSync(path.join(root, "games/engine/page.html"), "utf8"), esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const boot = stamped("boot", "js", (await transform(readFileSync(path.join(root, "games/engine/boot.js"), "utf8"), { minify: !dev, target: "es2018" })).code), outputs = Object.entries(res.metafile.outputs), local = (f) => f.split("public/play/")[1];
for (const s of slugs) {
  const m = JSON.parse(readFileSync(path.join(src, s, "manifest.json"), "utf8")), bg = m.palette?.bg ?? "#101a2c"; if (!/^#[0-9a-f]{6}$/i.test(bg)) throw new Error(`${s}: palette.bg must be a #rrggbb colour`);
  const [main, info] = outputs.find(([, v]) => v.entryPoint?.endsWith(`games/src/${s}/game.ts`)), chunks = info.imports.filter((i) => i.kind === "import-statement").map((i) => local(i.path));
  /* Every game has the same styles; one copy is enough. */
  const css = stamped("ui", "css", readFileSync(path.join(root, info.cssBundle), "utf8")); rmSync(path.join(root, info.cssBundle));
  /* Models and characters this game asks for by name can start downloading before its code has run. */
  const code = readFileSync(path.join(src, s, "game.ts"), "utf8"), names = (re, f) => [...new Set([...code.matchAll(re)].map((q) => q[1]))].map((n) => `${f}/${n}.glb`).filter((n) => existsSync(path.join(out, "_a", n))), who = names(/loadActor\("([a-z0-9]+)"/g, "chars");
  const models = [...names(/loadKit\("([a-z0-9]+)"\)/g, "kits"), ...(who.length ? ["chars/anims.glb", ...who] : [])];
  const up = (f) => `../${esc(f)}`, preload = [...chunks.map((c) => `<link rel="modulepreload" crossorigin href="${up(c)}">`), ...models.map((f) => `<link rel="preload" as="fetch" crossorigin href="${up(`_a/${f}?v=${version}`)}">`)].join("\n");
  const fill = { title: esc(m.title), bg, boot: up(boot), files: [main, ...chunks].map((f) => up(local(f) ?? f)).join(" "), css: up(css), preload, main: up(local(main)) };
  mkdirSync(path.join(out, s), { recursive: true }); writeFileSync(path.join(out, s, "index.html"), page.replace(/\{\{(\w+)\}\}/g, (_, k) => fill[k]));
}
const kb = (n) => `${(n / 1024).toFixed(0)} KB`, outs = Object.entries(res.metafile.outputs), chunks = outs.filter(([k, v]) => k.includes("/_a/js/") && !v.entryPoint?.includes("games/src/")).reduce((a, [, v]) => a + v.bytes, 0);
console.log(`${slugs.length} games built, shared code ${kb(chunks)}, assets v${version}`); if (dev || args.includes("--sizes")) for (const s of slugs) console.log(`  ${s.padEnd(20)} ${kb(outs.find(([, v]) => v.entryPoint?.endsWith(`games/src/${s}/game.ts`))[1].bytes)}`);
