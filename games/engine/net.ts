/** Downloading the game's own files. A lost packet or a sleeping connection must never leave a game loading for ever. */
const QUIET_MS = 8_000, TRIES = 3;
export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Resolves with `p`, or with `other` when it takes longer than `ms`. */
export const within = <T, U>(p: Promise<T>, ms: number, other: U): Promise<T | U> => { let t = 0; return Promise.race([p, new Promise<U>((r) => { t = window.setTimeout(() => r(other), ms); })]).finally(() => clearTimeout(t)); };

/** A file that never came, however often we asked. */
export class NoFile extends Error {}

/** Gives up on a silent download after eight seconds and asks again, the second and third time past the browser's cache. */
export async function grab(url: string): Promise<ArrayBuffer> {
  for (let n = 1; ; n++) {
    const stop = new AbortController(); let t = 0; const heard = () => { clearTimeout(t); t = window.setTimeout(() => stop.abort(), QUIET_MS); };
    try {
      heard(); const r = await fetch(url, { signal: stop.signal, ...(n > 1 ? { cache: "reload" as const } : {}) }); if (!r.ok) throw new Error(`${r.status} for ${url}`);
      const body = r.body?.getReader(); if (!body) return await r.arrayBuffer();
      const parts: Uint8Array[] = []; let size = 0; for (;;) { heard(); const { done, value } = await body.read(); if (done) break; parts.push(value); size += value.length; }
      const all = new Uint8Array(size); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return all.buffer;
    } catch (e) { if (n >= TRIES) throw new NoFile(`${url}: ${String(e)}`); await wait(n * 600); } finally { clearTimeout(t); }
  }
}
