import { describe, expect, it } from "vitest";
import { TEAMS, clash, shirtName, team } from "../../games/src/sixer-smash/teams";
import { beginOver, live, mayBowl, need, newMatch, overText, overBegins, oversOf, pickBowler, quota, score, setBowler, simOvers, sound, startInnings, target, type Ball, type Match, type Setup } from "../../games/src/sixer-smash/match";

const setup = (o: Partial<Setup> = {}): Setup => ({ sides: ["ind", "aus"], me: 0, overs: 5, venue: "x", sky: "sun", level: 1, seed: 7, ...o });
const begin = (o: Partial<Setup> = {}): Match => { const m = newMatch(setup(o)); m.toss = { won: 0, bat: 0 }; startInnings(m); return m; };
const rnd = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
/** Bowls these balls, choosing a bowler whenever an over begins. */
const bowl = (m: Match, ...balls: Ball[]) => balls.map((b) => { if (overBegins(live(m))) { beginOver(live(m)); setBowler(m, pickBowler(m)); } return score(m, b); });
const dot: Ball = { runs: 0 }, one: Ball = { runs: 1 }, four: Ball = { runs: 4, rope: true }, six: Ball = { runs: 6, rope: true }, wide: Ball = { runs: 0, extra: "wide" }, noball: Ball = { runs: 0, extra: "noball" }, clean: Ball = { runs: 0, out: { how: "bowled" } };

describe("cricket: the laws", () => {
  it("changes ends after odd runs and after an over", () => {
    const m = begin(), i = live(m); bowl(m, one); expect([i.striker, i.other]).toEqual([1, 0]); bowl(m, { runs: 2 }); expect(i.striker).toBe(1); bowl(m, { runs: 3 }); expect(i.striker).toBe(0);
    bowl(m, dot, dot, dot); expect(i.balls).toBe(6); expect(i.striker).toBe(1); expect(i.bowler).toBe(-1); expect(overText(i.balls)).toBe("1.0");
    bowl(m, dot, dot, dot, dot, dot, one); expect(i.striker).toBe(1); // a single off the last ball keeps him on strike
  });
  it("counts boundaries without changing ends", () => { const m = begin(), i = live(m); expect(bowl(m, four, six)).toEqual([["four"], ["six"]]); expect(i.striker).toBe(0); expect(i.bat[0]).toMatchObject({ runs: 10, balls: 2, fours: 1, sixes: 1 }); });
  it("a wide costs a run and is bowled again", () => { const m = begin(), i = live(m); bowl(m, wide, { runs: 1, extra: "wide" }); expect([i.runs, i.balls, i.extras.wide]).toEqual([3, 0, 3]); expect(i.bat[0]!.balls).toBe(0); expect(i.bowl[i.bowler]!.runs).toBe(3); expect(i.striker).toBe(1); });
  it("after a no-ball the next ball is a free hit: only a run-out counts", () => {
    const m = begin(), i = live(m); expect(bowl(m, noball)[0]).toContain("freehit"); expect(i.freeHit).toBe(true); expect(bowl(m, clean)[0]).not.toContain("wicket"); expect(i.wickets).toBe(0); expect(i.freeHit).toBe(false);
    bowl(m, noball, wide); expect(i.freeHit).toBe(true); expect(bowl(m, { runs: 0, out: { how: "runout", who: "other", by: 3 } })[0]).toContain("wicket");
  });
  it("byes and leg-byes go to neither batter nor bowler", () => { const m = begin(), i = live(m); bowl(m, { runs: 4, rope: true, extra: "bye" }, { runs: 1, extra: "legbye" }); expect([i.runs, i.bat[0]!.runs, i.extras.bye, i.extras.legbye]).toEqual([5, 0, 4, 1]); expect(i.bowl[i.bowler]!.runs).toBe(0); });
  it("a new batter takes strike after a catch, even when they crossed", () => { const m = begin(), i = live(m); bowl(m, { runs: 0, out: { how: "caught", by: 4, crossed: true } }); expect([i.striker, i.other, i.next]).toEqual([2, 1, 3]); expect(i.bat[0]!.how).toMatch(/^c Calloway b /); });
  it("knows who is run out when the batters have changed ends", () => {
    const a = begin(), i = live(a); bowl(a, { runs: 1, out: { how: "runout", who: "other", by: 2 } }); expect(i.bat[1]!.how).toMatch(/run out/); expect(i.bat[0]).toMatchObject({ runs: 1, how: "not out" });
    const b = begin(), j = live(b); bowl(b, { runs: 1, out: { how: "runout", who: "striker", by: 2 } }); expect(j.bat[0]!.how).toMatch(/run out/); expect(j.bat[1]!.how).toBe("not out"); expect(j.bowl[Number(Object.keys(j.bowl)[0])]!.wickets).toBe(0);
  });
  it("calls fifties, hundreds, hat-tricks and maidens", () => {
    const m = begin({ overs: 20 }); const facing = (b: Ball) => { const i = live(m); if (i.striker !== 0) [i.striker, i.other] = [i.other, i.striker]; return bowl(m, b)[0]!; }, got: string[] = []; for (let k = 0; k < 8; k++) got.push(...facing(six)); expect(got).not.toContain("fifty"); expect(facing({ runs: 2 })).toContain("fifty"); for (let k = 0; k < 8; k++) expect(facing(six)).not.toContain("fifty"); expect(live(m).bat[0]!.runs).toBe(98); expect(facing(four)).toEqual(expect.arrayContaining(["four", "hundred"]));
    const n = begin({ overs: 20 }); bowl(n, clean, clean); expect(bowl(n, clean)[0]).toContain("hattrick"); expect(bowl(n, dot, dot, dot)[2]).toEqual(expect.arrayContaining(["over", "maiden"]));
  });
  it("nobody bowls two overs in a row or more than his share", () => {
    for (const overs of [1, 2, 5, 10, 20, 50]) { const m = begin({ overs }), i = live(m); let last = -1; while (!i.done) { if (overBegins(i)) { beginOver(i); const b = pickBowler(m); expect(mayBowl(m)).toContain(b); expect(b).not.toBe(last); expect(oversOf(i, b)).toBeLessThan(quota(overs)); setBowler(m, b); last = b; } score(m, dot); } expect(i.balls).toBe(overs * 6); }
  });
  it("ends an innings at ten wickets, at the last ball or at the target", () => {
    const m = begin({ overs: 2 }); for (let k = 0; k < 10; k++) bowl(m, clean); expect(live(m).done).toBe(true); expect(live(m).wickets).toBe(10); expect(m.result).toBeNull(); expect(startInnings(m).side).toBe(1); expect(target(m)).toBe(1); expect(bowl(m, one)[0]).toEqual(expect.arrayContaining(["innings", "match"])); expect(m.result!.text).toBe("Australia won by 10 wickets");
    const n = begin({ overs: 1 }); bowl(n, six, six, dot, dot, dot, dot); startInnings(n); expect(need(n)).toMatchObject({ runs: 13, balls: 6 }); bowl(n, six, dot, dot, dot, dot, dot); expect(n.result!.text).toBe("India won by 6 runs"); expect(n.result!.star).toMatchObject({ side: 0, i: 0 });
    const t = begin({ overs: 1 }); bowl(t, one, dot, dot, dot, dot, dot); startInnings(t); bowl(t, one, dot, dot, dot, dot, dot); expect(t.result).toMatchObject({ winner: -1, text: "Match tied" });
  });
  it("a saved match can be read back, a broken one is refused", () => { const m = begin(); bowl(m, one, four, wide); const back = JSON.parse(JSON.stringify(m)); expect(sound(back)).toBe(true); expect(back).toEqual(m); expect(sound({ ...back, setup: { ...back.setup, overs: 3 } })).toBe(false); expect(sound({ ...back, setup: { ...back.setup, sides: ["ind", "ind"] } })).toBe(false); expect(sound(null)).toBe(false); expect(sound({ v: 1 })).toBe(false); });
  it("skipped overs give believable scores", () => {
    const mean = (overs: number, n = 160) => { let r = 0, w = 0; for (let k = 0; k < n; k++) { const m = begin({ overs, seed: k }); simOvers(m, overs, rnd(k * 97 + 5)); r += live(m).runs; w += live(m).wickets; expect(live(m).done).toBe(true); } return [r / n, w / n] as const; };
    const [r20, w20] = mean(20), [r50, w50] = mean(50), [r5] = mean(5); expect(r20).toBeGreaterThan(140); expect(r20).toBeLessThan(200); expect(w20).toBeGreaterThan(4); expect(w20).toBeLessThan(9); expect(r50).toBeGreaterThan(220); expect(r50).toBeLessThan(340); expect(w50).toBeLessThan(10); expect(r5).toBeGreaterThan(38); expect(r5).toBeLessThan(75);
  });
});
describe("cricket: the sides", () => {
  it("sixteen sides of eleven with one keeper, enough bowlers and a number each", () => { expect(TEAMS).toHaveLength(16); expect(new Set(TEAMS.map((t) => t.id)).size).toBe(16); for (const t of TEAMS) { expect(t.players, t.name).toHaveLength(11); expect(t.players.filter((p) => p.keeper), t.name).toHaveLength(1); expect(t.players.filter((p) => p.bowl > 0 && !p.keeper).length, t.name).toBeGreaterThanOrEqual(6); expect(new Set(t.players.map((p) => p.no)).size, t.name).toBe(11); for (const p of t.players) { expect(shirtName(p.name).length).toBeLessThanOrEqual(14); expect(p.head).toBeLessThan(10); expect(p.tone).toBeDefined(); } } });
  it("two sides never look the same", () => { for (const a of TEAMS) for (const b of TEAMS) { if (a === b) continue; expect(!clash(a.strip.shirt, b.strip.shirt) || !clash(a.strip.shirt, b.away.shirt), `${a.id} ${b.id}`).toBe(true); } expect(clash(team("ind").strip.shirt, team("afg").strip.shirt)).toBe(true); expect(clash(team("ind").strip.shirt, team("aus").strip.shirt)).toBe(false); });
});
