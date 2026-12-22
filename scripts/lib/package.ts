import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import yazl from "yazl";

export const GAMES_DIR = "games";
export const SDK_PATH = join(GAMES_DIR, "_sdk", "bv-sdk.js");
export const DIST_DIR = "dist-games";

/** Game folders that have a manifest.json (folders starting with "_" are tooling). */
export async function listGameSlugs(): Promise<string[]> {
  const entries = await readdir(GAMES_DIR, { withFileTypes: true });
  const out: string[] = [];
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith("_") || e.name.startsWith(".")) continue;
    try {
      await stat(join(GAMES_DIR, e.name, "manifest.json"));
      out.push(e.name);
    } catch {
      /* no manifest yet */
    }
  }
  return out.sort();
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.isFile()) out.push(p);
  }
  return out.sort();
}

/** Zips games/<slug>/** (with the current SDK copied in as bv-sdk.js) into a Buffer. */
export async function packageGame(slug: string): Promise<Buffer> {
  const root = join(GAMES_DIR, slug);
  const zip = new yazl.ZipFile();
  const mtime = new Date("2026-01-01T00:00:00Z"); // deterministic output
  for (const file of await walk(root)) {
    const rel = relative(root, file).split(sep).join("/");
    if (rel === "bv-sdk.js") continue;
    zip.addBuffer(await readFile(file), rel, { mtime, mode: 0o100644 });
  }
  zip.addBuffer(await readFile(SDK_PATH), "bv-sdk.js", { mtime, mode: 0o100644 });
  zip.end();
  const chunks: Buffer[] = [];
  for await (const chunk of zip.outputStream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks);
}
