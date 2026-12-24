import { THREE } from "@engine";
/* What stops feet, bullets and the camera: the outline of every stone as it stands there, seen from above. */
export interface Block {
  x: number; z: number; /** Reach from the middle. */ r: number; /** Height. Low things stop feet and bullets, but never the camera. */ h: number;
  /** Corners, one way round. */ pts: [number, number][]; /** The same outline as sides: which way each one faces, and how far it is from the middle. */ sides: [number, number, number][];
}

/** The outline of a model between the shins and the waist, as one convex shape. */
export function outline(geo: THREE.BufferGeometry, M: THREE.Matrix4, h: number, lo = 0.2, hi = 1.05): Block | null {
  const p = geo.attributes.position!, ix = geo.index, n = ix ? ix.count : p.count, V = [0, 1, 2].map(() => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3], all: [number, number][] = [];
  for (let i = 0; i < n; i += 3) {
    V.forEach((v, k) => v.fromBufferAttribute(p, ix ? ix.getX(i + k) : i + k).applyMatrix4(M)); if (Math.max(V[0].y, V[1].y, V[2].y) < lo || Math.min(V[0].y, V[1].y, V[2].y) > hi) continue;
    for (let k = 0; k < 3; k++) { const a = V[k]!, b = V[(k + 1) % 3]!; if (a.y >= lo && a.y <= hi) all.push([a.x, a.z]); for (const y of [lo, hi]) if ((a.y - y) * (b.y - y) < 0) { const t = (y - a.y) / (b.y - a.y); all.push([a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t]); } }
  }
  if (all.length < 3) return null; all.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: number[], a: number[], b: number[]) => (a[0]! - o[0]!) * (b[1]! - o[1]!) - (a[1]! - o[1]!) * (b[0]! - o[0]!), half = (l: [number, number][]) => { const s: [number, number][] = []; for (const q of l) { while (s.length > 1 && turn(s[s.length - 2]!, s[s.length - 1]!, q) <= 1e-4) s.pop(); s.push(q); } s.pop(); return s; };
  const hull = [...half(all), ...half([...all].reverse())], pts = hull.filter((q, i) => { const o = hull[(i + 1) % hull.length]!; return Math.hypot(q[0] - o[0], q[1] - o[1]) > 0.03; }); if (pts.length < 3) return null;
  const x = pts.reduce((s, q) => s + q[0], 0) / pts.length, z = pts.reduce((s, q) => s + q[1], 0) / pts.length;
  return { x, z, h, r: Math.max(...pts.map((q) => Math.hypot(q[0] - x, q[1] - z))), pts, sides: pts.map((a, i) => { const b = pts[(i + 1) % pts.length]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = (b[1] - a[1]) / l, nz = (a[0] - b[0]) / l; return [nx, nz, (a[0] - x) * nx + (a[1] - z) * nz]; }) };
}

/** Moves a round thing out of a block. */
export function push(b: Block, o: { x: number; z: number }, r: number) {
  const dx = o.x - b.x, dz = o.z - b.z; if (dx * dx + dz * dz >= (b.r + r) ** 2) return;
  let out = -1e9, nx = 0, nz = 0; for (const s of b.sides) { const q = dx * s[0] + dz * s[1] - s[2]; if (q > out) { out = q; nx = s[0]; nz = s[1]; } } if (out >= r) return;
  if (out <= 0) { o.x += nx * (r - out); o.z += nz * (r - out); return; }
  let best = r * r, cx = 0, cz = 0; for (let i = 0; i < b.pts.length; i++) { const p = b.pts[i]!, q = b.pts[(i + 1) % b.pts.length]!, ex = q[0] - p[0], ez = q[1] - p[1], t = Math.min(1, Math.max(0, ((o.x - p[0]) * ex + (o.z - p[1]) * ez) / (ex * ex + ez * ez))), x = p[0] + ex * t, z = p[1] + ez * t, d = (o.x - x) ** 2 + (o.z - z) ** 2; if (d < best) { best = d; cx = x; cz = z; } }
  if (best < r * r) { const l = Math.sqrt(best) || 1e-6; o.x = cx + ((o.x - cx) / l) * r; o.z = cz + ((o.z - cz) / l) * r; }
}

/** How far a line runs before it meets a block that is `pad` wider all round. */
export function meet(b: Block, x: number, z: number, ux: number, uz: number, pad = 0): number {
  let from = 0, to = Infinity; for (const [nx, nz, d] of b.sides) { const q = (x - b.x) * nx + (z - b.z) * nz - d - pad, v = ux * nx + uz * nz; if (Math.abs(v) < 1e-9) { if (q > 0) return Infinity; continue; } const t = -q / v; if (v < 0) from = Math.max(from, t); else to = Math.min(to, t); if (from > to) return Infinity; }
  return from;
}

/** Someone who walks, and which way round he goes when something big is in the way. */
export interface Walker { x: number; z: number; by?: Block | null; side?: number }
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** The heading that leads there: straight on, or round the big thing that stands between. Whoever has chosen a side keeps to it until the way is clear. */
export function way(big: Block[], o: Walker, tx: number, tz: number, r: number): number {
  const l = Math.hypot(tx - o.x, tz - o.z) || 1, ux = (tx - o.x) / l, uz = (tz - o.z) / l, to = Math.atan2(ux, uz); let near = l, by: Block | null = null; for (const b of big) { const t = meet(b, o.x, o.z, ux, uz, r * 0.6); if (t < near) { near = t; by = b; } }
  if (!by) { o.by = null; return to; }
  const mid = Math.atan2(by.x - o.x, by.z - o.z); if (o.by !== by) { o.by = by; o.side = wrap(to - mid) >= 0 ? 1 : -1; }
  let far = -9, a = to; for (const [cx, cz] of by.pts) { const m = Math.hypot(cx - by.x, cz - by.z), h = Math.atan2(cx + ((cx - by.x) / m) * (r + 0.35) - o.x, cz + ((cz - by.z) / m) * (r + 0.35) - o.z), e = wrap(h - mid) * o.side!; if (e > far) { far = e; a = h; } }
  return a;
}
