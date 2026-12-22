import { readFileSync } from "node:fs";
import path from "node:path";
import { ZipFile } from "yazl";
import { DIST_GAMES_DIR } from "./env";

export function distGameZip(slug: string): Buffer {
  return readFileSync(path.join(DIST_GAMES_DIR, `${slug}.zip`));
}

export function buildZip(entries: { name: string; data: string | Buffer }[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const zip = new ZipFile();
    for (const e of entries) zip.addBuffer(typeof e.data === "string" ? Buffer.from(e.data) : e.data, e.name);
    zip.end();
    const chunks: Buffer[] = [];
    zip.outputStream.on("data", (c: Buffer) => chunks.push(c));
    zip.outputStream.on("error", reject);
    zip.outputStream.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

/**
 * A zip-slip archive. yazl refuses "../" names, so the archive is built with
 * a same-length placeholder ("zz/evil.js") that is then rewritten to
 * "../evil.js" in both the local and the central directory headers
 * (CRCs cover file data only, so the archive stays well-formed).
 */
export async function zipSlipArchive(): Promise<Buffer> {
  const placeholder = "zz/evil.js";
  const evil = "../evil.js";
  const zip = await buildZip([
    { name: "index.html", data: "<!doctype html><title>x</title><p>x</p>" },
    { name: placeholder, data: "window.pwned = true;" },
  ]);
  const from = Buffer.from(placeholder);
  const to = Buffer.from(evil);
  let replaced = 0;
  for (let i = zip.indexOf(from); i !== -1; i = zip.indexOf(from, i + to.length)) {
    to.copy(zip, i);
    replaced++;
  }
  if (replaced < 2) throw new Error("zip-slip placeholder not found in both headers");
  return zip;
}
