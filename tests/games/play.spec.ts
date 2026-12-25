/**
 * What a player sees must be what the game does. The autopilot tests share a game's own idea of
 * the world, so they can't notice when the picture disagrees with it. These look at the picture.
 */
import { expect, test, type Page } from "@playwright/test";

interface Matrix { elements: number[] }
interface Instanced { isInstancedMesh?: boolean; name: string; count: number; instanceMatrix: { array: Float32Array; count: number }; computeBoundingSphere(): void }
interface Three { Raycaster: new () => { far: number; set(o: unknown, d: unknown): void; intersectObjects(l: unknown[], deep: boolean): unknown[] }; Vector3: new (x: number, y: number, z: number) => unknown; Matrix4: new () => Matrix }
interface Hooks {
  phase: string; score: number; state: Record<string, unknown> & { phase: string };
  start(): void; menu(): void; auto(v: boolean): void; seed(n: number): void; step(n?: number, dt?: number, draw?: boolean): void;
  game: { scene: { traverse(f: (o: Instanced) => void): void }; input: { emit(type: string, v?: unknown): void }; slow: number };
}
type GameWindow = Window & { __BV_TEST__: Hooks & Record<string, (...a: number[]) => unknown>; __THREE: Three };

async function open(page: Page, slug: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/play/${slug}/?manual&bg&q=low`);
  await page.waitForFunction(() => "__BV_TEST__" in window, null, { timeout: 60_000 });
  return errors;
}
test.use({ viewport: { width: 640, height: 400 } });

test("Helix Plunge: the ball falls through every gap and only through gaps", async ({ page }) => {
  await open(page, "helix-plunge");
  const r = await page.evaluate(() => {
    const { __BV_TEST__: t, __THREE: T } = window as unknown as GameWindow, floors: Instanced[] = [];
    t.game.scene.traverse((o) => { if (o.isInstancedMesh && o.instanceMatrix.count === 14 * 18) floors.push(o); });
    const ray = new T.Raycaster(), n = { fellThroughFloor: 0, fellThroughGap: 0, bouncedOnFloor: 0, bouncedOnGap: 0 };
    /** Is a piece of the floor drawn under the ball? */
    const under = (y: number) => { ray.set(new T.Vector3(0, y + 0.6, 2), new T.Vector3(0, -1, 0)); ray.far = 1.2; for (const o of floors) o.computeBoundingSphere(); return ray.intersectObjects(floors, false).length > 0; };
    t.start(); let speed = 0;
    for (let i = 0; i < 3000; i++) {
      const before = t.state as unknown as { idx: number; y: number }, drawn = under(-before.idx * 2.75);
      t.game.input.emit("drag", { dx: 3 }); t.step(1, 1 / 60, false);
      const now = t.state as unknown as { idx: number; y: number; phase: string; done: boolean };
      if (now.phase !== "play") { t.start(); speed = 0; continue; }
      const next = now.y - before.y;
      if (now.idx > before.idx) n[drawn ? "fellThroughFloor" : "fellThroughGap"]++;
      else if (speed < 0 && next > 0 && !now.done) n[drawn ? "bouncedOnFloor" : "bouncedOnGap"]++;
      speed = next;
    }
    return n;
  });
  expect(r).toMatchObject({ fellThroughFloor: 0, bouncedOnGap: 0 });
  expect(r.fellThroughGap).toBeGreaterThan(5);
  expect(r.bouncedOnFloor).toBeGreaterThan(5);
});

test("Hop Crossing: every car and train drives forwards", async ({ page }) => {
  await open(page, "hop-crossing");
  const r = await page.evaluate(() => {
    const t = (window as unknown as GameWindow).__BV_TEST__, seen = { left: 0, right: 0, trains: 0 }, backwards: string[] = [];
    /** Name, place and the way the front points, for everything on wheels. Cars look towards -z and locomotives towards -x in their own space. */
    const list = () => { const l: { k: string; x: number; z: number; front: number }[] = []; t.game.scene.traverse((o) => { const loco = /Locomotive/.test(o.name); if (!o.isInstancedMesh || !(loco || /^(sedan|suv|hatchback|taxi|police|van|truck|delivery|garbage|fire|ambulance|tractor)/i.test(o.name))) return; for (let i = 0; i < o.count; i++) { const m = o.instanceMatrix.array, a = i * 16; l.push({ k: o.name, x: m[a + 12]!, z: m[a + 14]!, front: loco ? -m[a]! : -m[a + 8]! }); } }); return l; };
    for (const seed of [3, 7, 21]) {
      t.seed(seed); t.start(); t.step(2, 1 / 60, false);
      for (let i = 0; i < 900; i++) {
        const a = list(); t.step(1, 1 / 60, false); const b = list(); if (i % 20) continue;
        for (const q of a) { const w = b.find((v) => v.k === q.k && Math.abs(v.z - q.z) < 0.01 && Math.abs(v.x - q.x) < 1.2 && v.x !== q.x); if (!w) continue; const go = Math.sign(w.x - q.x); if (Math.sign(q.front) !== go) backwards.push(q.k); if (/Locomotive/.test(q.k)) seen.trains++; else seen[go > 0 ? "right" : "left"]++; }
      }
    }
    return { seen, backwards: [...new Set(backwards)] };
  });
  expect(r.backwards).toEqual([]);
  expect(Math.min(r.seen.left, r.seen.right)).toBeGreaterThan(20);
  expect(r.seen.trains).toBeGreaterThan(0);
});

test("Ice Serpent: every edge leads to the other side", async ({ page }) => {
  await open(page, "ice-serpent");
  for (const dir of ["right", "down", "left", "up"]) {
    const r = await page.evaluate((d) => {
      const t = (window as unknown as GameWindow).__BV_TEST__, axis = d === "left" || d === "right" ? "x" : "y";
      t.seed(9); t.start(); if (d === "left") { t.game.input.emit("dir", "down"); t.step(20, 1 / 60, false); } if (d !== "right") t.game.input.emit("dir", d);
      let jumps = 0, was = (t.state as unknown as Record<string, number>)[axis]!;
      for (let i = 0; i < 700 && t.phase === "play" && !t.state.dead; i++) { t.step(1, 1 / 60, false); const now = (t.state as unknown as Record<string, number>)[axis]!; if (Math.abs(now - was) > 5) jumps++; was = now; }
      return { jumps, dead: t.state.dead };
    }, dir);
    expect(r.dead, dir).toBe(false);
    expect(r.jumps, dir).toBeGreaterThan(1);
  }
});

test("Gale Climb: every gap can be crossed, and the wide ones say how", async ({ page }) => {
  await open(page, "gale-climb");
  const bad = await page.evaluate(() => {
    const t = (window as unknown as GameWindow).__BV_TEST__, out: unknown[] = []; let n = 0;
    for (let seed = 1; seed <= 25; seed++) for (const height of [0, 60, 130, 220]) {
      t.seed(seed * 7); t.start(); t.warp!(height);
      for (const gap of t.reach!() as { from: string; tap: number; hold: number; sign: number }[]) { n++; if (gap.from === "mush" ? gap.tap < 1 : gap.sign ? gap.hold < 0.85 : gap.tap < 0.6) out.push(gap); }
    }
    return { n, out: out.slice(0, 5) };
  });
  expect(bad.n).toBeGreaterThan(500);
  expect(bad.out).toEqual([]);
});

test("Hoop Heat: a miss costs a ball, a basket gives it back, and none left ends the run", async ({ page }) => {
  await open(page, "hoop-heat");
  const r = await page.evaluate(() => {
    const t = (window as unknown as GameWindow).__BV_TEST__, balls = () => t.state.balls as number; t.seed(5); t.start(); t.step(40, 1 / 60, false);
    const start = balls(); t.shoot!(0, 0); const thrown = balls(); t.step(80, 1 / 60, false); const scored = balls(); let shots = 0;
    for (let i = 0; i < 3000 && t.phase === "play"; i++) { const b = balls(); if (i % 60 === 0) { t.shoot!(3, 1.9); if (balls() < b) shots++; } t.step(1, 1 / 60, false); }
    return { start, thrown, scored, shots, left: balls(), phase: t.phase };
  });
  expect(r).toMatchObject({ start: 10, thrown: 9, left: 0, phase: "over" });
  expect(r.scored).toBeGreaterThanOrEqual(10);
  expect(r.shots).toBe(r.scored);
});

test("Sixer Smash: a whole match, from the toss to the result, and nothing is left to carry on", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await open(page, "sixer-smash");
  // Nothing a running match needs may still have to come from the server.
  await page.route("**/play/**", (r) => r.fulfill({ status: 404, body: "" }));
  const r = await page.evaluate(async () => {
    interface Innings { side: number; runs: number; wickets: number; balls: number; bat: { runs: number }[]; extras: Record<string, number> }
    type Cricket = Hooks & { match(): { innings: Innings[]; result: { text: string } | null; setup: { overs: number } } | null };
    const t = (window as unknown as { __BV_TEST__: Cricket }).__BV_TEST__, g = t.game as unknown as { save: { data: { match?: unknown; last?: unknown } } };
    g.save.data.last = { sides: ["ind", "nzl"], overs: 1, venue: "london", level: 0 }; // what the match centre offers first
    t.seed(3); t.start(); t.auto(true);
    let end: ReturnType<Cricket["match"]> = null, kept = false;
    for (let i = 0; i < 900 && t.phase !== "over"; i++) { t.step(45, 1 / 30, false); await new Promise((f) => setTimeout(f, 0)); const m = t.match(); if (m) { end = structuredClone(m); if (!m.result && m.innings.length) kept ||= !!g.save.data.match; } }
    const sum = (x: Innings) => x.bat.reduce((a, b) => a + b.runs, 0) + Object.values(x.extras).reduce((a, b) => a + b, 0);
    return { phase: t.phase, result: end?.result?.text ?? null, innings: end?.innings.map((x) => ({ balls: x.balls, wickets: x.wickets, adds: x.runs - sum(x) })) ?? [], sides: end?.innings.map((x) => x.side), kept, left: g.save.data.match ?? null };
  });
  expect(r.phase, JSON.stringify(r)).toBe("over");
  expect(r.result).toMatch(/won by|tied/);
  expect(new Set(r.sides).size).toBe(2);
  for (const x of r.innings) { expect(x.adds, "runs of the batters and extras make the total").toBe(0); expect(x.balls).toBeLessThanOrEqual(6); expect(x.balls === 6 || x.wickets === 10 || x === r.innings[1]).toBe(true); }
  expect(r.kept, "a running match is saved").toBe(true);
  expect(r.left, "a finished one is not").toBeNull();
  expect(errors).toEqual([]);
});

test("Last Light: V changes the view, and W walks the way each view looks", async ({ page }) => {
  await open(page, "last-light");
  const r = await page.evaluate(() => {
    const t = (window as unknown as GameWindow).__BV_TEST__, at = () => [t.state.x as number, t.state.z as number] as const, keys = (t.game.input as unknown as { keys: Set<string> }).keys;
    const walk = () => { const [x, z] = at(); keys.add("KeyW"); t.step(30, 1 / 60, false); keys.delete("KeyW"); const [X, Z] = at(); return [Math.round((X - x) * 10) / 10, Math.round((Z - z) * 10) / 10] as const; };
    t.seed(2); t.start(); t.step(2, 1 / 60, false); const first = t.state.view;
    t.put!(9, 5); t.look!(Math.PI / 2); const east = walk(); // from behind, looking towards +x
    t.game.input.emit("key", "KeyV"); const second = t.state.view; t.put!(9, 5); const north = walk(); // from above, W is up the screen
    t.game.input.emit("key", "KeyV");
    return { first, second, third: t.state.view, east, north };
  });
  expect(r).toMatchObject({ first: "back", second: "top", third: "back" });
  expect(r.east[0]).toBeGreaterThan(1.5);
  expect(Math.abs(r.east[1])).toBeLessThan(0.5);
  expect(r.north[1]).toBeLessThan(-1.5);
  expect(Math.abs(r.north[0])).toBeLessThan(0.5);
});

test("Last Light: stones stop you where you see them, and nowhere else", async ({ page }) => {
  await open(page, "last-light");
  const r = await page.evaluate(() => {
    type Yard = { geometry: { index: { array: ArrayLike<number> }; attributes: { position: { array: ArrayLike<number> } } } };
    const t = (window as unknown as GameWindow).__BV_TEST__, N = 620, C = 0.1, wrong: string[] = [], n = { stone: 0, free: 0, blocked: 0 }, yards: Yard[] = []; t.game.scene.traverse((o) => { if (o.name === "yard") yards.push(o as unknown as Yard); }); t.start(); t.step(1, 1 / 60, false);
    /* a map of the graveyard from above: 2 where something stands between the shins and the waist, 1 where there is at least a step */
    const map = new Uint8Array(N * N), cell = (x: number, z: number) => Math.floor(x / C + N / 2) + Math.floor(z / C + N / 2) * N, indoors = (x: number, z: number) => { let walls = 0; for (let k = 0; k < 16; k++) for (let d = 0.1; d < 9; d += 0.05) if (map[cell(x + Math.cos(k * 0.3927) * d, z + Math.sin(k * 0.3927) * d)] === 2) { walls++; break; } return walls === 16; };
    for (const { geometry: { attributes: { position: { array: p } }, index: { array: ix } } } of yards) for (let i = 0; i < ix.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((e) => p[ix[i + k]! * 3 + e]!)) as [number[], number[], number[]]; if (Math.max(a[1]!, b[1]!, c[1]!) < 0.18 || Math.min(a[1]!, b[1]!, c[1]!) > 1.05 || Math.hypot(a[0]!, a[2]!) > 30) continue;
      const long = Math.max(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!), Math.hypot(c[0]! - b[0]!, c[1]! - b[1]!, c[2]! - b[2]!), Math.hypot(a[0]! - c[0]!, a[1]! - c[1]!, a[2]! - c[2]!)), q = Math.ceil(long / 0.06);
      for (let u = 0; u <= q; u++) for (let v = 0; v <= q - u; v++) { const [x, y, z] = [0, 1, 2].map((e) => a[e]! + ((b[e]! - a[e]!) * u + (c[e]! - a[e]!) * v) / q) as [number, number, number]; if (y < 0.18 || y > 1.05) continue; const k = cell(x, z); map[k] = Math.max(map[k]!, y > 0.3 && y < 1 ? 2 : 1); }
    }
    for (let i = 0; i < N * N; i++) { const x = ((i % N) + 0.5 - N / 2) * C, z = (Math.floor(i / N) + 0.5 - N / 2) * C; if (map[i] === 2 && Math.hypot(x, z) < 23.4) { n.stone++; if (t.free!(x, z)) wrong.push(`stands inside a stone at ${x.toFixed(1)}, ${z.toFixed(1)}`); } }
    for (let x = -23; x <= 23; x += 0.25) for (let z = -23; z <= 23; z += 0.25) { if (Math.hypot(x, z) > 23.2) continue; if (t.free!(x, z)) { n.free++; continue; } n.blocked++; let near = false; for (let a = -0.8; a <= 0.8 && !near; a += 0.1) for (let b = -0.8; b <= 0.8; b += 0.1) if (a * a + b * b < 0.62 && map[cell(x + a, z + b)]) { near = true; break; } if (!near && !indoors(x, z)) wrong.push(`stopped by nothing at ${x}, ${z}`); }
    return { wrong: wrong.slice(0, 12), all: wrong.length, n };
  });
  expect(r.wrong, JSON.stringify(r)).toEqual([]);
  expect(Math.min(r.n.stone, r.n.free, r.n.blocked)).toBeGreaterThan(500);
});

test("Last Light: every skeleton finds its way to the hero, wherever he hides", async ({ page }) => {
  await open(page, "last-light");
  const r = await page.evaluate(() => {
    type Bones = { x: number; z: number; v: number; st: string; k: string }; const t = (window as unknown as GameWindow).__BV_TEST__, late: string[] = []; let came = 0;
    for (const [x, z] of [[0, 5], [-19.5, -9.2], [-14.6, -18.4], [13.8, 18.6], [12, -14.5], [21.5, 2], [0, -3]] as const) {
      if (!t.free!(x, z)) { late.push(`${x}, ${z} is not a place to stand`); continue; }
      t.seed(x * 3 + 90); t.start(); t.auto(false); t.wave!(6); const seen = new Map<Bones, { from: string; at: number; want: number; done: boolean }>();
      for (let n = 0; n < 60 * 55; n += 6) {
        t.put!(x, z); t.heal!(); t.step(6, 1 / 60, false);
        for (const b of t.zeds!() as Bones[]) { if (b.st === "rise" || b.st === "die") continue; let q = seen.get(b); const d = Math.hypot(b.x - x, b.z - z); if (!q) seen.set(b, (q = { from: `${b.k} from ${b.x.toFixed(1)}, ${b.z.toFixed(1)}`, at: n / 60, want: d / b.v, done: false })); if (!q.done && (d < 2.8 || b.st === "hit")) { q.done = true; came++; } }
      }
      for (const q of seen.values()) if (!q.done && 55 - q.at > q.want * 2 + 6) late.push(`${q.from} never got to ${x}, ${z}: ${(55 - q.at).toFixed(0)} s for a walk of ${q.want.toFixed(0)} s`);
    }
    return { late, came };
  });
  expect(r.late, JSON.stringify(r)).toEqual([]);
  expect(r.came).toBeGreaterThan(80);
});

test("Idol Escape: the straights are long", async ({ page }) => {
  await open(page, "idol-escape");
  const r = await page.evaluate(() => {
    const t = (window as unknown as GameWindow).__BV_TEST__, secs: number[] = [], places = new Set<string>(); let dead = 0;
    for (const seed of [1, 2, 3]) {
      t.seed(seed); t.start(); t.auto(true); let turns = -1;
      for (let i = 0; i < 60 * 70; i++) { t.step(1, 1 / 60, false); const s = t.state; places.add(s.zone as string); if (s.dead) { dead++; break; } if (s.turns !== turns) { turns = s.turns as number; secs.push(s.secs as number); } }
    }
    return { shortest: Math.min(...secs), stretches: secs.length, places: [...places].sort(), dead };
  });
  expect(r.shortest).toBeGreaterThan(7);
  expect(r.stretches).toBeGreaterThan(15);
  expect(r.places).toEqual(["hall", "stone", "trail", "wood"]);
  expect(r.dead).toBe(0); // the autopilot can always get through, so a player can too
});

test("Idol Escape: you fall where the ground is missing and hit what stands there, and nothing else", async ({ page }) => {
  await open(page, "idol-escape");
  const r = await page.evaluate(() => {
    const { __BV_TEST__: t, __THREE: T } = window as unknown as GameWindow, sets: Instanced[] = [], wrong: string[] = [], n = { ground: 0, holes: 0, blocked: 0, free: 0 };
    t.game.scene.traverse((o) => { if (o.isInstancedMesh) sets.push(o); });
    const floor = sets.filter((o) => /^(slab|broken|half|trail|pit|plank|hall|junction)/.test(o.name)), things = sets.filter((o) => /^(totem|crates|column|stump|side|rocks)$/.test(o.name)), ray = new T.Raycaster();
    const hit = (l: Instanced[], x: number, y: number, z: number, dx: number, dy: number, dz: number, far: number) => { ray.set(new T.Vector3(x, y, z), new T.Vector3(dx, dy, dz)); ray.far = far; return ray.intersectObjects(l, false).length > 0; };
    type Spot = { x: number; z: number; dx: number; dz: number; falls: boolean; hits: boolean };
    for (const seed of [2, 5]) {
      t.seed(seed); t.start();
      for (let k = 0; k < 4; k++) {
        const len = t.state.len as number, blocks = t.blocks!() as number[];
        for (let a = 4.25; a < len - 2; a += 24) { // a quarter metre off the tile edges, so no sample lies exactly on the rim of a hole
          t.near!(len - a); t.step(1, 0.0001, false); for (const o of [...floor, ...things]) if (o.count) o.computeBoundingSphere();
          for (let s = a; s < Math.min(a + 24, len - 2); s += 1.5) for (const l of [-1, 0, 1]) { const p = t.spot!(s, l) as Spot, drawn = [-0.15, 0, 0.15].some((e) => hit(floor, p.x + p.dx * e, 0.5, p.z + p.dz * e, 0, -1, 0, 1)); /* a foot is wider than the joint between two planks */ n[p.falls ? "holes" : "ground"]++; if (drawn === p.falls) wrong.push(`seed ${seed} stretch ${k} at ${s.toFixed(1)} lane ${l}: ${p.falls ? "falls on drawn ground" : "stands on nothing"}`); }
          for (const s of blocks) if (s >= a && s < a + 24) for (const l of [-1, 0, 1]) { const p = t.spot!(s, l) as Spot, there = hit(things, p.x - p.dx * 2.5, 0.9, p.z - p.dz * 2.5, p.dx, 0, p.dz, 5); n[p.hits ? "blocked" : "free"]++; if (there !== p.hits) wrong.push(`seed ${seed} stretch ${k} at ${s.toFixed(1)} lane ${l}: ${p.hits ? "hits nothing you can see" : "runs through something"}`); }
        }
        t.corner!();
      }
    }
    return { wrong: wrong.slice(0, 12), all: wrong.length, n };
  });
  expect(r.wrong, JSON.stringify(r)).toEqual([]);
  expect(Math.min(r.n.holes, r.n.blocked, r.n.free)).toBeGreaterThan(8);
});

test("Neon Descent: the road you see is the road that carries you", async ({ page }) => {
  await open(page, "neon-descent");
  const r = await page.evaluate(() => {
    type Piece = { i: number; kind: string }; type Deck = { geometry: { drawRange: { count: number }; index: { array: ArrayLike<number> }; attributes: Record<"position" | "aT", { array: ArrayLike<number> }> } };
    const t = (window as unknown as GameWindow).__BV_TEST__, wrong: string[] = [], n = { edges: 0, road: 0, gaps: 0 }; let deck!: Deck; t.game.scene.traverse((o) => { if (o.name === "deck") deck = o as unknown as Deck; });
    for (const seed of [1, 2, 3, 4]) {
      t.seed(seed); t.start(); t.auto(true);
      for (let k = 0; k < 30; k++) {
        t.step(25, 1 / 60, false); if (t.state.dead) break;
        const { index, drawRange, attributes: { position: p, aT } } = deck.geometry, inside = new Set<number>();
        for (let q = 0; q < drawRange.count; q += 6) { // two triangles, from one edge of the road to the other
          const [a, b] = [index.array[q]! * 3, index.array[q + 1]! * 3], s = aT.array[a + 1]! / 8; if (aT.array[a + 2]! <= 0 || s % 1 < 0.1 || s % 1 > 0.9) continue; inside.add(Math.floor(s)); // not at a joint, where the road may change its width
          const x = p.array[a]!, z = p.array[a + 2]!, w = Math.hypot(p.array[b]! - x, p.array[b + 2]! - z), ux = (p.array[b]! - x) / w, uz = (p.array[b + 2]! - z) / w, at = (d: number) => t.holds!(x + ux * d, z + uz * d); n.edges += 2;
          for (const [d, on] of [[0, true], [w, true], [-0.45, false], [w + 0.45, false]] as const) if (at(d) !== on) wrong.push(`seed ${seed} at ${(s * 8).toFixed(1)} m: the ball ${on ? "falls through the road" : "rolls beside the road"}`);
        }
        const road = t.road!() as Piece[]; for (const c of road.slice(1, -1)) { const gap = c.kind === "gap"; n[gap ? "gaps" : "road"]++; if (inside.has(c.i) === gap) wrong.push(`seed ${seed} piece ${c.i}: ${gap ? "a hole you can't see" : "road you can't see"}`); }
      }
    }
    return { wrong: wrong.slice(0, 12), all: wrong.length, n };
  });
  expect(r.wrong, JSON.stringify(r)).toEqual([]);
  expect(Math.min(r.n.edges, r.n.gaps, r.n.road)).toBeGreaterThan(20);
});

test("Sixer Smash: the bat is on the ball when it is hit, whatever the stroke and wherever the ball comes", async ({ page }) => {
  await open(page, "sixer-smash");
  const r = await page.evaluate(() => {
    type V = [number, number, number];
    interface Delivery { t: number; left: boolean; read: { t: number; off: number; y: number }; swing: { shot: string; hit: { how: string } | null } | null; bowl(d: object, skill: number): void }
    type Cricket = Hooks & { quick(o: object, bat: number): void; live(): Delivery; setAim(a: number): void; swing(loft: boolean, dir: number): void; ball(): V; bat(): [V, V] };
    const t = (window as unknown as { __BV_TEST__: Cricket }).__BV_TEST__, gaps: number[] = [], off: string[] = [];
    /** From the middle of the ball to the middle line of the blade. */
    const gap = (q: V, [a, b]: [V, V]) => { const d = b.map((x, i) => x - a[i]!), v = q.map((x, i) => x - a[i]!), k = Math.max(0, Math.min(1, (d[0]! * v[0]! + d[1]! * v[1]! + d[2]! * v[2]!) / (d[0]! ** 2 + d[1]! ** 2 + d[2]! ** 2))); return Math.hypot(...v.map((x, i) => x - d[i]! * k)); };
    t.seed(4); t.start();
    for (const length of [1.5, 4.2, 7.6, 9.2]) for (const line of [-0.5, -0.15, 0.15, 0.6]) for (const dir of [-70, 0, 70]) for (const loft of [false, true]) {
      t.quick({ overs: 2, venue: "london", sky: "sun", level: 0, seed: 4 }, 0); t.step(16, 1 / 60, false); const l = t.live();
      l.bowl({ how: "fast", leftArm: false, kind: "seam", speed: 35, line, length, from: [-0.15, 2.1, -9], toLeft: l.left }, 0.9);
      for (let i = 0; i < 900 && l.t < l.read.t - 0.235; i++) t.step(1, 1 / 120, false);
      t.setAim(dir); t.swing(loft, dir); let best = 9; const until = l.read.t + 0.1;
      for (let i = 0; i < 200 && l.t < until; i++) { t.step(1, 1 / 200, false); best = Math.min(best, gap(t.ball(), t.bat())); }
      const how = l.swing?.hit?.how; if (!how || how === "miss") continue; gaps.push(best);
      if (best > 0.2) off.push(`${l.swing!.shot}, ball ${l.read.off.toFixed(2)} m from the body and ${l.read.y.toFixed(2)} m high: ${best.toFixed(2)} m apart`);
    }
    gaps.sort((a, b) => a - b);
    return { hits: gaps.length, usual: gaps[Math.floor(gaps.length / 2)] ?? 9, off };
  });
  expect(r.off).toEqual([]);
  expect(r.hits).toBeGreaterThan(60);
  expect(r.usual, "half a blade and half a ball").toBeLessThan(0.075);
});

test("Sixer Smash: the two batters who win it find each other, whatever they were doing", async ({ page }) => {
  await open(page, "sixer-smash");
  const r = await page.evaluate(() => {
    interface Actor { p: { x: number; z: number }; update(dt: number): void; walkTo(x: number, z: number, v: number): void }
    type Cricket = Hooks & { quick(o: object, bat: number): void; cast(): { all: Actor[]; striker: Actor; other: Actor; victory(batting: boolean): unknown } };
    const t = (window as unknown as { __BV_TEST__: Cricket }).__BV_TEST__, out: number[] = [];
    t.start();
    /* standing at both ends; walking towards each other after a four; already together after a six; running past each other */
    for (const [s, o, busy] of [[9, -7.4, false], [6, -5, true], [0.5, -0.4, true], [-2, 4, true]] as [number, number, boolean][]) {
      t.quick({ overs: 1, venue: "dubai", sky: "sun", level: 0, seed: 4, sides: ["ind", "aus"] }, 0); t.step(4, 1 / 30, false);
      const c = t.cast(), S = c.striker, O = c.other; S.p.x = -0.3; S.p.z = s; O.p.x = -1.4; O.p.z = o; if (busy) { S.walkTo(-0.8, o, 1.5); O.walkTo(-0.9, s, 1.6); }
      c.victory(true); for (let i = 0; i < 160; i++) for (const a of c.all) a.update(1 / 30);
      out.push(Math.hypot(S.p.x - O.p.x, S.p.z - O.p.z));
    }
    return out;
  });
  for (const d of r) { expect(d, r.join(" ")).toBeGreaterThan(0.45); expect(d, r.join(" ")).toBeLessThan(0.85); }
});

test("Sixer Smash: every name fits on its shirt, in all sixteen teams", async ({ page }) => {
  await open(page, "sixer-smash");
  const r = await page.evaluate(() => {
    type Cricket = Hooks & { quick(o: object, bat: number): void; cast(): { P: { names: { image: HTMLCanvasElement } } } };
    const t = (window as unknown as { __BV_TEST__: Cricket }).__BV_TEST__, ids = ["ind", "pak", "aus", "eng", "nzl", "rsa", "win", "sri", "ban", "afg", "nep", "irl", "zim", "ned", "uae", "usa"], wrong: string[] = []; let seen = 0;
    t.start();
    for (let n = 0; n < ids.length; n += 2) {
      t.quick({ overs: 1, venue: "london", sky: "sun", level: 0, seed: 4, sides: [ids[n], ids[n + 1]] }, 0);
      const c = t.cast().P.names.image, x = c.getContext("2d")!;
      /* 22 backs, then the two chests: the letters end where the cloth turns round the body. */
      for (let cell = 0; cell < 24; cell++) {
        const d = x.getImageData((cell % 4) * 256, Math.floor(cell / 4) * 256, 256, 256).data, edge = cell < 22 ? 20 : 6; let from = 256, to = -1;
        for (let i = 0; i < 65536; i++) if (d[i * 4]! > 60) { from = Math.min(from, i % 256); to = Math.max(to, i % 256); }
        seen++; if (to < 0 || from < edge || to > 255 - edge) wrong.push(`${ids[n]}-${ids[n + 1]} ${cell}: ${from}-${to}`);
      }
    }
    return { seen, wrong };
  });
  expect(r.wrong).toEqual([]);
  expect(r.seen).toBe(192);
});

test("Sixer Smash: nobody walks into the lens, and the bowling meter goes with the ball", async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, "sixer-smash");
  const r = await page.evaluate(async () => {
    type V = [number, number, number];
    interface Actor { p: { on: boolean; body: { hip: V }; world(v: V): V } }
    type Cricket = Hooks & { quick(o: object, bat: number): void; auto(on: boolean): void; state: { cam: string; mode: string }; cast(): { all: Actor[] }; tv(): { at: { x: number; z: number } }; tape(): { playing: boolean }; live(): { t: number } | null };
    const t = (window as unknown as { __BV_TEST__: Cricket }).__BV_TEST__, close = ["umpire", "joy", "face", "raise", "walk", "drop", "win"], C = (t.game as unknown as { camera: { fov: number; position: { x: number; z: number }; updateMatrixWorld(): void; matrixWorld: { elements: number[] } } }).camera, meter = document.querySelector(".power")!;
    let shown = 0, spoiled = 0, runUp = 0, late = 0;
    for (const seed of [3, 6, 9]) {
      t.start(); t.seed(seed); t.quick({ overs: 2, venue: "london", sky: "sun", sides: ["eng", "rsa"], seed, level: 1 }, seed % 2); t.auto(true); let ended = 0;
      for (let i = 0; i < 14_000 && ended < 90; i++) {
        t.step(1, 1 / 30, false); if (i % 200 === 0) await new Promise((f) => setTimeout(f, 0)); if (t.state.mode === "end") ended++;
        const l = t.live(); if (l && t.state.mode === "ball" && meter.classList.contains("on")) { if (l.t < 0) runUp++; else late++; }
        if (!close.includes(t.state.cam) || t.tape().playing) continue;
        /* the person shown stands where the camera looks; anyone else within arm's reach of the lens spoils the picture */
        C.updateMatrixWorld(); const m = C.matrixWorld.elements, e = C.position, at = t.tv().at, wide = Math.tan((C.fov * Math.PI) / 360) * (16 / 9), here = t.cast().all.filter((a) => a.p.on).map((a) => a.p.world(a.p.body.hip)), far = (h: V) => Math.hypot(h[0] - at.x, h[2] - at.z), self = here.reduce((a, b) => (far(b) < far(a) ? b : a));
        shown++; if (here.some((h) => { const x = h[0] - e.x, z = h[2] - e.z, f = -(x * m[8]! + z * m[10]!); return h !== self && f > 0.1 && f < 1.6 && Math.abs(x * m[0]! + z * m[2]!) < f * wide + 0.3; })) spoiled++;
      }
    }
    return { shown, spoiled, runUp, late };
  });
  expect(r.shown, JSON.stringify(r)).toBeGreaterThan(1000);
  expect(r.spoiled / r.shown, JSON.stringify(r)).toBeLessThan(0.004);
  expect(r.runUp).toBeGreaterThan(100);
  expect(r.late).toBe(0);
});

test("High graphics: a broken pixel stays one pixel, and a blinding one never floods the screen", async ({ page }) => {
  await page.goto("/play/neon-descent/?manual&bg&q=high"); await page.waitForFunction(() => "__BV_TEST__" in window, null, { timeout: 60_000 });
  const r = await page.evaluate(async () => {
    type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
    const { __BV_TEST__: t, __THREE: T } = window as unknown as { __BV_TEST__: Hooks; __THREE: Any }, g = t.game as Any, R = g.gfx.renderer, light = () => { t.step(1, 0.0001, true); const c = document.createElement("canvas"); c.width = 64; c.height = 36; const x = c.getContext("2d")!; x.drawImage(R.domElement, 0, 0, 64, 36); const d = x.getImageData(0, 0, 64, 36).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i]! + d[i + 1]! + d[i + 2]!; return s / (64 * 36 * 3); };
    t.seed(3); t.start(); t.step(60, 1 / 60, false); for (let i = 0; i < 40 && !g.gfx.post; i++) await new Promise((f) => setTimeout(f, 250)); const clean = light();
    const dot = (color: string) => { const m = new T.Mesh(new T.PlaneGeometry(0.02, 0.02), new T.ShaderMaterial({ depthTest: false, transparent: true, vertexShader: "void main(){ gl_Position=vec4(position.xy,0.,1.); }", fragmentShader: `uniform float z; void main(){ gl_FragColor=vec4(vec3(${color}),1.); }`, uniforms: { z: { value: 0 } } })); m.frustumCulled = false; m.renderOrder = 999; g.scene.add(m); const v = light(); g.scene.remove(m); return v; };
    return { effects: !!g.gfx.post, clean, broken: dot("sqrt(z-1.)"), endless: dot("1./z"), blinding: dot("60000.") };
  });
  expect(r.effects, "the effects chain is running").toBe(true);
  expect(r.clean).toBeGreaterThan(20);
  for (const v of [r.broken, r.endless]) expect(v, JSON.stringify(r)).toBeGreaterThan(r.clean * 0.9);
  for (const v of [r.broken, r.endless, r.blinding]) expect(v, JSON.stringify(r)).toBeLessThan(r.clean * 1.15);
});
