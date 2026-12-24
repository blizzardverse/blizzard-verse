import { team, type Player } from "./teams";
/* The laws of the game and the scorebook. No pictures, no clock: a match is plain data that can be saved at any ball and carried on later. */
export const OVERS = [1, 2, 5, 10, 20, 50] as const;
export type Out = "bowled" | "caught" | "lbw" | "runout" | "stumped";
export interface Ball {
  /** Runs the batters ran, or 4 and 6 with `rope`. */ runs: number; rope?: boolean; extra?: "wide" | "noball" | "bye" | "legbye";
  out?: { how: Out; /** Which of the two is out; bowled, caught, lbw and stumped are always the striker. */ who?: "striker" | "other"; /** Number in the fielding side of the man who caught or threw it. */ by?: number; /** They had crossed when it happened. */ crossed?: boolean };
}
export interface Bat { runs: number; balls: number; fours: number; sixes: number; /** "" until he is out; "not out" while he bats. */ how: string }
export interface Spell { balls: number; runs: number; wickets: number; maidens: number; wides: number }
export interface Innings { side: 0 | 1; runs: number; wickets: number; balls: number; extras: { wide: number; noball: number; bye: number; legbye: number }; bat: Bat[]; bowl: Record<number, Spell>; striker: number; other: number; next: number; bowler: number; last: number; /** What happened in this over: "4", "W", "wd", "1nb"… */ over: string[]; overRuns: number; freeHit: boolean; falls: [number, number, number][]; stand: { runs: number; balls: number }; /** Runs after each over. */ curve: number[]; done: boolean; /** Wickets with the bowler's last balls, for a hat-trick. */ streak: Record<number, number> }
export interface Setup { sides: [string, string]; /** Which side the player has. */ me: 0 | 1; overs: number; venue: string; sky: string; level: 0 | 1 | 2 | 3; seed: number }
export interface Match { v: 1; setup: Setup; toss: { won: 0 | 1; bat: 0 | 1 } | null; innings: Innings[]; /** Set when the game is over. */ result: Result | null; when: number; /** Ball count for the weather and the random numbers. */ n: number; rain: { at: number; left: number; done: boolean } | null }
export interface Result { winner: 0 | 1 | -1; text: string; star: { side: 0 | 1; i: number; line: string } }
/** Things worth a shout, in the order they matter. */
export type News = "four" | "six" | "wicket" | "duck" | "fifty" | "hundred" | "stand50" | "stand100" | "team50" | "three" | "five" | "hattrick" | "maiden" | "over" | "innings" | "match" | "freehit" | "dot";

export const newMatch = (setup: Setup): Match => ({ v: 1, setup, toss: null, innings: [], result: null, when: 0, n: 0, rain: null });
const bats = (): Bat[] => Array.from({ length: 11 }, () => ({ runs: 0, balls: 0, fours: 0, sixes: 0, how: "" }));
export function startInnings(m: Match): Innings {
  const side = (m.innings.length === 0 ? m.toss!.bat : 1 - m.innings[0]!.side) as 0 | 1, i: Innings = { side, runs: 0, wickets: 0, balls: 0, extras: { wide: 0, noball: 0, bye: 0, legbye: 0 }, bat: bats(), bowl: {}, striker: 0, other: 1, next: 2, bowler: -1, last: -1, over: [], overRuns: 0, freeHit: false, falls: [], stand: { runs: 0, balls: 0 }, curve: [], done: false, streak: {} };
  i.bat[0]!.how = i.bat[1]!.how = "not out"; m.innings.push(i); return i;
}
export const live = (m: Match): Innings => m.innings[m.innings.length - 1]!;
export const sideOf = (m: Match, s: 0 | 1) => team(m.setup.sides[s]);
export const batters = (m: Match) => sideOf(m, live(m).side).players;
export const bowlers = (m: Match) => sideOf(m, (1 - live(m).side) as 0 | 1).players;
export const target = (m: Match): number | null => (m.innings.length > 1 ? m.innings[0]!.runs + 1 : null);
export const quota = (overs: number) => Math.max(1, Math.ceil(overs / 5));
export const overText = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;
const spell = (i: Innings, b: number): Spell => (i.bowl[b] ??= { balls: 0, runs: 0, wickets: 0, maidens: 0, wides: 0 });
/** Overs of the fielding side's man. */
export const oversOf = (i: Innings, b: number) => Math.floor((i.bowl[b]?.balls ?? 0) / 6);
/** Who may bowl the next over: he bowls at all, did not bowl the last one and has overs left. Someone always may. */
export function mayBowl(m: Match): number[] {
  const i = live(m), q = quota(m.setup.overs), p = bowlers(m), all = p.map((x, k) => [x, k] as const).filter(([x]) => x.bowl > 0 && !x.keeper).map(([, k]) => k), ok = all.filter((k) => k !== i.last && oversOf(i, k) < q); if (ok.length) return ok;
  const any = p.map((_, k) => k).filter((k) => !p[k]!.keeper && k !== i.last && oversOf(i, k) < q); return any.length ? any : all.filter((k) => k !== i.last);
}
/** A sensible captain's choice: spread the best, keep them for the end, take off the expensive. */
export function pickBowler(m: Match): number {
  const i = live(m), ok = mayBowl(m), p = bowlers(m), q = quota(m.setup.overs), left = m.setup.overs - Math.floor(i.balls / 6), n = Math.floor(i.balls / 6), total = m.setup.overs; let best = ok[0]!, top = -1e9;
  for (const k of ok) { const s = i.bowl[k], x = p[k]!, rem = q - oversOf(i, k), quick = x.how === "fast" || x.how === "medium"; let v = x.bowl; const phase = n / total; v += quick ? (phase < 0.3 ? 14 : phase > 0.8 ? 12 : -4) : phase > 0.3 && phase < 0.8 ? 10 : -4; if (s && s.balls) v += s.wickets * 5 - (s.runs / (s.balls / 6) - 8) * 1.8; if (left > 4 && rem === 1 && x.bowl > 88 && phase < 0.75) v -= 16; v += ((m.setup.seed + n * 13 + k * 7) % 9) - 4; if (v > top) { top = v; best = k; } }
  return best;
}
export function setBowler(m: Match, b: number) { const i = live(m); i.bowler = b; spell(i, b); }
export const overBegins = (i: Innings) => i.bowler < 0;

/** Writes one ball into the book and says what there is to shout about. */
export function score(m: Match, b: Ball): News[] {
  const i = live(m), news: News[] = [], s = i.bat[i.striker]!, sp = spell(i, i.bowler), wide = b.extra === "wide", nb = b.extra === "noball", bye = b.extra === "bye" || b.extra === "legbye", legal = !wide && !nb, free = i.freeHit; let out = b.out; m.n++;
  if (out && (free || nb) && out.how !== "runout") out = undefined; if (out && wide && out.how !== "runout" && out.how !== "stumped") out = undefined;
  const hadS = s.runs, hadT = i.runs, hadP = i.stand.runs, off = wide || bye ? 0 : b.runs, plus = wide || nb ? 1 : 0, total = b.runs + plus;
  s.runs += off; if (!wide) { s.balls++; i.stand.balls++; } if (b.rope && off === 4) { s.fours++; news.push("four"); } if (b.rope && off === 6) { s.sixes++; news.push("six"); } else if (b.rope && off !== 4) news.push("four");
  if (wide) { i.extras.wide += total; sp.wides++; } if (nb) i.extras.noball++; if (b.extra === "bye") i.extras.bye += b.runs; if (b.extra === "legbye") i.extras.legbye += b.runs;
  i.runs += total; i.stand.runs += total; const cost = bye ? 0 : total; sp.runs += cost; i.overRuns += cost; if (legal) { i.balls++; sp.balls++; }
  i.over.push(out ? (b.runs ? `W${b.runs}` : "W") : wide ? (b.runs ? `${b.runs + 1}wd` : "wd") : nb ? (b.runs ? `${b.runs}nb` : "nb") : b.extra === "bye" ? `${b.runs}b` : b.extra === "legbye" ? `${b.runs}lb` : String(b.runs));
  if (hadS < 50 && s.runs >= 50 && s.runs < 100) news.push("fifty"); if (Math.floor(hadS / 100) < Math.floor(s.runs / 100)) news.push("hundred"); else if (hadS >= 100 && Math.floor(hadS / 50) < Math.floor(s.runs / 50)) news.push("fifty"); if (hadP < 50 && i.stand.runs >= 50) news.push("stand50"); if (hadP < 100 && i.stand.runs >= 100) news.push("stand100"); if (Math.floor(hadT / 50) < Math.floor(i.runs / 50)) news.push("team50");
  /* An odd number of runs brings the other man on strike. */
  if (!b.rope && b.runs % 2) [i.striker, i.other] = [i.other, i.striker];
  if (legal) i.streak[i.bowler] ??= 0;
  if (out) {
    /* `who` speaks of the ends as they were when the ball was bowled. */
    const was = out.who === "other" ? "other" : "striker", odd = !b.rope && b.runs % 2 === 1, gone = (was === "striker") !== odd ? i.striker : i.other, g = i.bat[gone]!, name = (k?: number) => (k === undefined ? "" : bowlers(m)[k]!.name.split(" ").pop()!), bw = name(i.bowler);
    g.how = out.how === "bowled" ? `b ${bw}` : out.how === "lbw" ? `lbw b ${bw}` : out.how === "caught" ? (out.by === i.bowler ? `c & b ${bw}` : `c ${name(out.by)} b ${bw}`) : out.how === "stumped" ? `st ${name(out.by)} b ${bw}` : `run out (${name(out.by)})`;
    i.wickets++; i.falls.push([i.wickets, i.runs, i.balls]); i.stand = { runs: 0, balls: 0 }; news.push("wicket"); if (g.runs === 0) news.push("duck");
    if (out.how !== "runout") { sp.wickets++; if (sp.wickets === 3) news.push("three"); if (sp.wickets === 5) news.push("five"); i.streak[i.bowler] = (i.streak[i.bowler] ?? 0) + 1; if (i.streak[i.bowler] === 3) news.push("hattrick"); } else if (legal) i.streak[i.bowler] = 0;
    if (i.wickets < 10) { const n = i.next++; i.bat[n]!.how = "not out"; if (gone === i.striker) i.striker = n; else i.other = n; /* A caught batter's partner stays at his end: the new man always takes strike. */ if (out.how === "caught" && i.striker !== n) [i.striker, i.other] = [i.other, i.striker]; }
  } else if (legal) i.streak[i.bowler] = 0;
  i.freeHit = nb || (free && wide); if (i.freeHit && nb) news.push("freehit"); if (!total && !out) news.push("dot");
  const t = target(m), won = t !== null && i.runs >= t, over = legal && i.balls % 6 === 0;
  if (over) { news.push("over"); if (i.overRuns === 0) { sp.maidens++; news.push("maiden"); } i.curve.push(i.runs); if (!won && i.wickets < 10) [i.striker, i.other] = [i.other, i.striker]; i.last = i.bowler; i.bowler = -1; }
  if (i.wickets >= 10 || i.balls >= m.setup.overs * 6 || won) { i.done = true; if (!over) i.curve.push(i.runs); news.push("innings"); if (m.innings.length > 1) { finish(m); news.push("match"); } }
  return news;
}
/** Clears the last over's marks once a new one begins. */
export const beginOver = (i: Innings) => { i.over = []; i.overRuns = 0; };

function finish(m: Match) {
  const [a, b] = m.innings as [Innings, Innings], S = (s: 0 | 1) => sideOf(m, s).name; let winner: 0 | 1 | -1 = -1, text = "Match tied";
  if (b.runs > a.runs) { winner = b.side; const w = 10 - b.wickets; text = `${S(b.side)} won by ${w} wicket${w === 1 ? "" : "s"}`; } else if (a.runs > b.runs) { winner = a.side; const r = a.runs - b.runs; text = `${S(a.side)} won by ${r} run${r === 1 ? "" : "s"}`; }
  let star = { side: 0 as 0 | 1, i: 0, line: "" }, top = -1; for (const s of [0, 1] as const) { const bat = m.innings.find((x) => x.side === s)!, bowl = m.innings.find((x) => x.side !== s)!; for (let k = 0; k < 11; k++) { const x = bat.bat[k]!, w = bowl.bowl[k], par = (bat.runs / Math.max(1, bat.balls)), v = x.runs + x.sixes * 2 + x.fours + (x.balls ? (x.runs / x.balls - par) * x.balls * 0.5 : 0) + (w ? w.wickets * 22 + Math.max(-15, (w.balls / 6) * 8 - w.runs) : 0) + (s === winner ? 12 : 0); if (v > top) { top = v; const parts: string[] = []; if (x.balls) parts.push(`${x.runs} (${x.balls})`); if (w && w.wickets) parts.push(`${w.wickets}/${w.runs}`); star = { side: s, i: k, line: parts.join(" and ") }; } } }
  m.result = { winner, text, star };
}
/** One line for the chase or the first innings. */
export function need(m: Match): { runs: number; balls: number; rate: number } | null { const t = target(m); if (t === null) return null; const i = live(m), balls = m.setup.overs * 6 - i.balls, runs = Math.max(0, t - i.runs); return { runs, balls, rate: balls ? (runs / balls) * 6 : 0 }; }
export const rate = (i: Innings) => (i.balls ? (i.runs / i.balls) * 6 : 0);
/** First overs with only two men out: a third of the way in short games, six in twenty, ten in fifty. */
export const powerplay = (overs: number) => (overs >= 50 ? 10 : overs >= 20 ? 6 : overs >= 10 ? 3 : overs >= 5 ? 1 : 0);

/* ------------------------------------------------ overs played by the numbers ------------------------------------------------ */
/** Chances of 0 1 2 3 4 6 W extra for a batter against a bowler; `push` 0 careful to 1 all-out attack. */
export function odds(bat: Player, bowl: Player, push: number): number[] {
  const d = (bat.bat - (bowl.bowl || 40)) / 100, a = push, six = Math.max(0.004, 0.016 + 0.095 * a * (0.5 + bat.power) + d * 0.035), four = Math.max(0.02, 0.085 + 0.085 * a + d * 0.09), w = Math.max(0.012, 0.030 + 0.060 * a * a - d * 0.052), ex = 0.035, two = 0.065 + 0.02 * a, three = 0.006, dot = Math.max(0.12, 0.40 - 0.18 * a - d * 0.22), one = Math.max(0.08, 1 - six - four - w - ex - two - three - dot); return [dot, one, two, three, four, six, w, ex];
}
/** A ball by the numbers, for overs that are skipped. */
export function simBall(m: Match, r: () => number): Ball {
  const i = live(m), n = need(m), left = m.setup.overs * 6 - i.balls, phase = i.balls / (m.setup.overs * 6), base = m.setup.overs >= 50 ? 0.12 : m.setup.overs >= 20 ? 0.36 : 0.62, push = Math.max(0, Math.min(1, n ? (n.rate - 5) / 9 : base + (phase > 0.75 ? 0.3 : phase < 0.2 ? 0.08 : 0) - (i.wickets > 6 ? 0.2 : 0) - (left < 0 ? 1 : 0))), p = odds(batters(m)[i.striker]!, bowlers(m)[i.bowler]!, push); let x = r() * p.reduce((a, b) => a + b, 0), k = 0; while (k < 7 && (x -= p[k]!) > 0) k++;
  if (k === 7) return r() < 0.72 ? { runs: 0, extra: "wide" } : r() < 0.3 ? { runs: r() < 0.5 ? 1 : 0, extra: "noball" } : { runs: 1, extra: r() < 0.5 ? "legbye" : "bye" };
  if (k === 6) { const h = r(), how: Out = h < 0.58 ? "caught" : h < 0.78 ? "bowled" : h < 0.88 ? "lbw" : h < 0.95 ? "runout" : "stumped", keeper = bowlers(m).findIndex((q) => q.keeper), spin = /off|leg/.test(bowlers(m)[i.bowler]!.how); if (how === "stumped" && !spin) return { runs: 0, out: { how: "bowled" } }; return { runs: 0, out: { how, by: how === "caught" ? (r() < 0.25 ? keeper : Math.floor(r() * 11)) : how === "stumped" ? keeper : how === "runout" ? Math.floor(r() * 11) : undefined, ...(how === "runout" ? { who: r() < 0.5 ? ("striker" as const) : ("other" as const) } : {}) } }; }
  return k === 5 ? { runs: 6, rope: true } : k === 4 ? { runs: 4, rope: true } : { runs: k };
}
/** Plays whole overs by the numbers. */
export function simOvers(m: Match, overs: number, r: () => number) { const i = live(m); let n = overs; while (n > 0 && !i.done) { if (overBegins(i)) { beginOver(i); setBowler(m, pickBowler(m)); } if (score(m, simBall(m, r)).includes("over")) n--; } }
/** Checks a saved match before it is trusted. */
export function sound(x: unknown): x is Match { try { const m = x as Match; if (!m || m.v !== 1 || !OVERS.includes(m.setup.overs as 1) || !Array.isArray(m.innings) || m.innings.length > 2) return false; if (m.setup.sides.some((s) => team(s).id !== s) || m.setup.sides[0] === m.setup.sides[1]) return false; if (m.innings.length && !m.toss) return false; return m.innings.every((i) => [i.runs, i.wickets, i.balls, i.striker, i.other, i.next].every((n) => Number.isInteger(n) && n >= 0) && i.wickets <= 10 && i.balls <= m.setup.overs * 6 && i.bat.length === 11 && i.striker < 11 && i.other < 11 && i.bat.every((b) => Number.isInteger(b.runs) && typeof b.how === "string") && Array.isArray(i.over)); } catch { return false; } }
