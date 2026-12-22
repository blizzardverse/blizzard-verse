/** On-site search. Kept apart from the catalogue so the browser only downloads the word list, not every game text. */
export interface SearchEntry {
  slug: string;
  title: string;
  words: string;
}

export const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Every typed word must match the start of some word; title matches rank first. */
export function searchGames(query: string, index: readonly SearchEntry[], limit = 24): string[] {
  const words = norm(query.slice(0, 60)).split(" ").filter(Boolean).slice(0, 6);
  if (!words.length) return [];
  const out: { slug: string; s: number }[] = [];
  for (const e of index) {
    const all = ` ${e.words}`, title = ` ${norm(e.title)}`;
    let s = 0;
    for (const w of words) {
      if (title.includes(` ${w}`)) s += 10;
      else if (all.includes(` ${w}`)) s += 3;
      else if (w.length > 2 && title.includes(w)) s += 2;
      else { s = -1; break; }
    }
    if (s > 0) out.push({ slug: e.slug, s });
  }
  return out.sort((a, b) => b.s - a.s || a.slug.localeCompare(b.slug)).slice(0, limit).map((x) => x.slug);
}
