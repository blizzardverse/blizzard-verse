import * as THREE from "three";
import { uber, type UberOpts } from "./gfx";
import { Rng, TAU, clamp, lerp } from "./util";

/* Leaves, palms, ferns, vines and grass. Every plant is cut out of one texture that is drawn when the game starts,
   and carries its own colours, so a whole jungle is one material and a handful of draw calls. */
const N = 1024;
/** Left, top, width, height in the texture. Fronds and vines grow from the bottom edge upwards. */
const CELL = { round: [0, 0, 360, 360], sharp: [364, 0, 360, 360], palm: [728, 0, 296, 700], fern: [0, 364, 220, 656], broad: [224, 364, 250, 656], vine: [478, 364, 246, 656], grass: [728, 704, 296, 300], solid: [1010, 1010, 8, 8] } as const;
export type Leaf = keyof typeof CELL;

let sheet: THREE.DataTexture | null = null;
function atlas() {
  if (sheet) return sheet; const cv = document.createElement("canvas"); cv.width = cv.height = N; const c = cv.getContext("2d", { willReadFrequently: true })!, r = new Rng(12), grey = (v: number) => { const q = Math.round(clamp(v) * 255); return `rgb(${q},${q},${Math.round(q * 0.96)})`; };
  /** One leaf standing on (x, y), lit from its right side, with a pale rib. */
  const leaf = (x: number, y: number, a: number, len: number, w: number, tone: number, fat = 0.75) => {
    c.save(); c.translate(x, y); c.rotate(a);
    for (const s of [-1, 1]) { c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(s * w * 1.15, -len * 0.16, s * w * fat, -len * 0.74, 0, -len); c.closePath(); const g = c.createLinearGradient(0, 0, s * w, -len * 0.4); g.addColorStop(0, grey(tone - (s < 0 ? 0.14 : 0.04))); g.addColorStop(1, grey(tone + (s < 0 ? -0.02 : 0.13))); c.fillStyle = g; c.fill(); }
    c.strokeStyle = grey(tone + 0.2); c.lineWidth = Math.max(0.8, w * 0.08); c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -len * 0.92); c.stroke(); c.restore();
  };
  const cut = (k: Leaf, f: (w: number, h: number) => void) => { const [x, y, w, h] = CELL[k]; c.save(); c.beginPath(); c.rect(x + 1, y + 1, w - 2, h - 2); c.clip(); c.translate(x, y); f(w, h); c.restore(); };
  for (const [k, fat, wide] of [["round", 0.98, 0.42], ["sharp", 0.5, 0.27]] as const) cut(k, (w) => {
    const m = w / 2; for (const [n, d0, d1, len, tone] of [[24, 0.42, 0.5, 0.42, 0.5], [22, 0.28, 0.42, 0.4, 0.64], [16, 0.12, 0.3, 0.38, 0.78], [8, 0, 0.14, 0.34, 0.88]] as const) for (let i = 0; i < n; i++) { const a = (i / n) * TAU + r.range(-0.12, 0.12), d = r.range(d0, d1) * m * 0.9, l = Math.min(len * m * r.range(0.8, 1.1), m * 0.97 - d); leaf(m + Math.sin(a) * d, m - Math.cos(a) * d, a + r.range(-0.4, 0.4), l, l * wide * r.range(0.85, 1.1), tone + r.range(-0.06, 0.07), fat); }
  });
  cut("palm", (w, h) => {
    const m = w / 2, at = (t: number) => h - 6 - t * (h - 40); for (const side of [-1, 1]) for (let i = 0; i < 46; i++) { const t = 0.1 + (i / 46) * 0.88, e = Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.13)), 0.62), l = Math.min((m - 5) * 1.12, (m - 4) * e * r.range(0.96, 1.16)); leaf(m, at(t), side * (lerp(1.34, 0.5, t * t) + r.range(-0.05, 0.05)), l, 8.2 * (0.55 + e * 0.5), r.range(0.62, 0.84) + (i % 2) * 0.05, 0.6); }
    leaf(m, at(0.94), 0, 34, 6, 0.8); c.strokeStyle = grey(0.95); c.lineWidth = 6; c.beginPath(); c.moveTo(m, h); c.lineTo(m, at(0.96)); c.stroke();
  });
  cut("fern", (w, h) => {
    const m = w / 2; for (let i = 0; i < 25; i++) { const t = i / 25, y = h - 14 - Math.pow(t, 0.9) * (h - 50), e = Math.pow(1 - t, 0.75) * (0.55 + 0.45 * Math.min(1, t * 5)); for (const side of [-1, 1]) { const l = (m - 5) * e * r.range(0.93, 1.03); leaf(m, y, side * lerp(1.32, 0.72, t), l, 12 * (0.45 + e * 0.6), r.range(0.62, 0.82), 1.05); } }
    leaf(m, 46, 0, 40, 6, 0.85); c.strokeStyle = grey(0.5); c.lineWidth = 5; c.beginPath(); c.moveTo(m, h); c.lineTo(m, 40); c.stroke();
  });
  cut("broad", (w, h) => {
    const m = w / 2; for (const side of [-1, 1]) for (let i = 0; i < 32; i++) { const t = i / 31, y = h - 46 - t * (h - 116), e = Math.pow(Math.sin(Math.PI * (0.09 + t * 0.87)), 0.52), l = (m - 6) * e * (r.chance(0.13) ? 0.8 : 1), sl = lerp(0.12, 0.5, t) * l; c.beginPath(); c.moveTo(m, y + 13); c.quadraticCurveTo(m + side * l * 0.6, y + 9 - sl * 0.7, m + side * l, y - sl - 3); c.quadraticCurveTo(m + side * l * 0.6, y - 13 - sl * 0.7, m, y - 10); c.closePath(); const g = c.createLinearGradient(m, 0, m + side * l, 0), v = 0.67 + (i % 2) * 0.05 + (side > 0 ? 0.08 : -0.05); g.addColorStop(0, grey(v - 0.12)); g.addColorStop(0.35, grey(v)); g.addColorStop(1, grey(v + 0.1)); c.fillStyle = g; c.fill(); }
    c.strokeStyle = grey(0.98); c.lineWidth = 9; c.lineCap = "round"; c.beginPath(); c.moveTo(m, h); c.lineTo(m, h * 0.3); c.stroke(); c.lineWidth = 4; c.beginPath(); c.moveTo(m, h * 0.3); c.lineTo(m, 66); c.stroke();
  });
  cut("vine", (w, h) => {
    for (const [x0, am, ph, n, far] of [[0.5, 0.1, 0, 26, 0.99], [0.3, 0.09, 2, 17, 0.72], [0.7, 0.08, 4, 14, 0.56]] as const) { const x = (t: number) => w * (x0 + Math.sin(t * 7 + ph) * am), y = (t: number) => t * h * far - 4; c.strokeStyle = grey(0.42); c.lineWidth = 5; c.beginPath(); for (let i = 0; i <= 40; i++) i ? c.lineTo(x(i / 40), y(i / 40)) : c.moveTo(x(0), y(0)); c.stroke(); for (let i = 0; i < n; i++) { const t = (i + 0.4) / n, s = i % 2 ? 1 : -1, l = lerp(48, 26, t) * r.range(0.8, 1.15); leaf(x(t), y(t), s * r.range(1.5, 2.3), l, l * 0.44, r.range(0.56, 0.9), 0.85); } }
  });
  cut("grass", (w, h) => { for (let i = 0; i < 46; i++) { const q = i / 46, x = w * (0.5 + r.range(-0.2, 0.2)), a = r.range(-0.62, 0.62), l = h * r.range(0.42, 0.93) * Math.cos(a * 0.8); c.beginPath(); const tx = x + Math.sin(a) * l * 1.05, ty = h - Math.cos(a) * l, cx = x + Math.sin(a) * l * 0.3, cy = h - l * 0.62, b = r.range(3.6, 6.4); c.moveTo(x - b, h + 2); c.quadraticCurveTo(cx - b * 0.6, cy, tx, ty); c.quadraticCurveTo(cx + b * 0.9, cy, x + b, h + 2); c.closePath(); const g = c.createLinearGradient(0, h, 0, ty), v = 0.5 + q * 0.34; g.addColorStop(0, grey(v * 0.62)); g.addColorStop(1, grey(v + 0.18)); c.fillStyle = g; c.fill(); } });
  cut("solid", (w, h) => { c.fillStyle = "#fff"; c.fillRect(0, 0, w, h); });
  /* Transparent pixels get a mid tone, so leaf edges stay green instead of turning black far away. */
  const im = c.getImageData(0, 0, N, N).data, d = new Uint8Array(im.length); for (let i = 0; i < d.length; i += 4) { const a = im[i + 3]!; for (let k = 0; k < 3; k++) d[i + k] = a < 12 ? 158 : im[i + k]!; d[i + 3] = a; } const s = CELL.solid; for (let y = s[1]; y < s[1] + 8; y++) for (let x = s[0]; x < s[0] + 8; x++) d.fill(255, (y * N + x) * 4, (y * N + x) * 4 + 4);
  sheet = new THREE.DataTexture(d as any, N, N, THREE.RGBAFormat); sheet.colorSpace = THREE.SRGBColorSpace; sheet.magFilter = THREE.LinearFilter; sheet.minFilter = THREE.LinearMipmapLinearFilter; sheet.generateMipmaps = true; sheet.anisotropy = 4; sheet.needsUpdate = true; return sheet;
}
/** The one material for all plants. */
export const leafMat = (o: UberOpts = {}) => uber({ kit: true, map: atlas(), alphaTest: 0.42, side: THREE.DoubleSide, leafy: true, rim: false, env: 0.3, ...o });

type V3 = [number, number, number]; const A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), Z = new THREE.Vector3(), C = new THREE.Color(), LO = new THREE.Color(), HI = new THREE.Color(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3();
/** Grows one geometry out of clumps, fronds, vines, tufts and solid wood. */
export class Plant {
  private p: number[] = []; private n: number[] = []; private c: number[] = []; private t: number[] = []; private m: number[] = []; private i: number[] = [];
  constructor(public r: Rng) {}
  private v(x: number, y: number, z: number, nx: number, ny: number, nz: number, col: THREE.Color, cell: Leaf, u: number, w: number, sway: number, rough = 0.78) { const [cx, cy, cw, ch] = CELL[cell], l = Math.hypot(nx, ny, nz) || 1; this.p.push(x, y, z); this.n.push(nx / l, ny / l, nz / l); this.c.push(col.r, col.g, col.b); this.t.push((cx + 1.5 + u * (cw - 3)) / N, (cy + 1.5 + w * (ch - 3)) / N); this.m.push(rough * 255, 0, 0, clamp(sway) * 255); return this.p.length / 3 - 1; }
  /** A ball of leaves: cards scattered over it, all shaded as one round shape. */
  clump(at: V3, R: number, o: { n?: number; lo: string; hi: string; cell?: Leaf; flat?: number; size?: number; sway?: number }) {
    const r = this.r, n = o.n ?? 26, flat = o.flat ?? 0.78, sway = o.sway ?? 0.5; LO.set(o.lo); HI.set(o.hi);
    for (let k = 0; k < n; k++) {
      const y = 1 - ((k + 0.5) / n) * 1.72, q = Math.sqrt(Math.max(0, 1 - y * y)), a = k * 2.39996 + r.range(-0.3, 0.3), d = r.range(0.62, 0.92); D.set(Math.cos(a) * q, y, Math.sin(a) * q); const cx = at[0] + D.x * R * d, cy = at[1] + D.y * R * d * flat, cz = at[2] + D.z * R * d, s = R * (o.size ?? 0.62) * r.range(0.82, 1.18);
      Z.copy(D).multiplyScalar(0.75).add(A.set(r.range(-0.7, 0.7), r.range(-0.5, 0.7), r.range(-0.7, 0.7))).normalize(); A.set(0, 1, 0).addScaledVector(Z, -Z.y); if (A.lengthSq() < 0.01) A.set(1, 0, 0); A.normalize().applyAxisAngle(Z, r.range(-1.2, 1.2)); B.crossVectors(A, Z);
      const id: number[] = []; for (const [u, w] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) { const x = cx + (B.x * u + A.x * w) * s, yy = cy + (B.y * u + A.y * w) * s, z = cz + (B.z * u + A.z * w) * s, ry = (yy - at[1]) / (R * flat); C.copy(LO).lerp(HI, clamp(Math.pow(clamp(ry * 0.46 + 0.52), 1.35) * r.range(0.86, 1.12))); id.push(this.v(x, yy, z, (x - at[0]) / R, ry * 0.9 + 0.42, (z - at[2]) / R, C, o.cell ?? "round", u * 0.5 + 0.5, 0.5 - w * 0.5, sway)); } this.i.push(id[0]!, id[1]!, id[2]!, id[0]!, id[2]!, id[3]!);
    } return this;
  }
  /** A bent leaf from its stalk outwards: palm, fern or banana. `rise` is its first angle, `droop` how far it bends down. */
  frond(at: V3, yaw: number, o: { len: number; w: number; rise?: number; droop?: number; cell: Leaf; lo: string; hi: string; seg?: number; fold?: number; sway?: number }) {
    const n = o.seg ?? 5, step = o.len / n, dx = Math.sin(yaw), dz = Math.cos(yaw), fold = o.fold ?? 0.24; let e = o.rise ?? 0.7, x = at[0], y = at[1], z = at[2], old: number[] | null = null; LO.set(o.lo); HI.set(o.hi);
    for (let k = 0; k <= n; k++) {
      const t = k / n, up = Math.cos(e), out = -Math.sin(e), id: number[] = []; for (const s of [-1, 0, 1]) { C.copy(LO).lerp(HI, clamp(0.25 + t * 0.65 + (s ? 0.12 : -0.1))); id.push(this.v(x + dz * s * o.w * 0.5, y - Math.abs(s) * o.w * fold * (0.4 + t * 0.6), z - dx * s * o.w * 0.5, dx * out * 0.8 + dz * s * 0.45, up + 0.35, dz * out * 0.8 - dx * s * 0.45, C, o.cell, s * 0.5 + 0.5, 1 - t, (o.sway ?? 0.7) * t)); }
      if (old) for (const a of [0, 1]) this.i.push(old[a]!, old[a + 1]!, id[a + 1]!, old[a]!, id[a + 1]!, id[a]!); old = id; x += dx * Math.cos(e) * step; z += dz * Math.cos(e) * step; y += Math.sin(e) * step; e -= ((o.droop ?? 1.5) / n) * (0.6 + t * 0.8);
    } return this;
  }
  /** Fronds in a ring. */
  rosette(at: V3, n: number, o: Parameters<Plant["frond"]>[2] & { vary?: number }) { const r = this.r, v = o.vary ?? 0.25, a0 = r.next() * TAU; for (let k = 0; k < n; k++) this.frond(at, a0 + (k / n) * TAU + r.range(-0.25, 0.25), { ...o, len: o.len * r.range(1 - v, 1 + v * 0.5), rise: (o.rise ?? 0.7) + r.range(-0.25, 0.25), droop: (o.droop ?? 1.5) * r.range(0.85, 1.15) }); return this; }
  /** Creepers hanging straight down from a point. */
  vine(at: V3, yaw: number, len: number, w: number, lo: string, hi: string, sway = 0.5) { LO.set(lo); HI.set(hi); const dx = Math.cos(yaw), dz = -Math.sin(yaw), n = 3; let old: number[] | null = null; for (let k = 0; k <= n; k++) { const t = k / n, id: number[] = []; C.copy(HI).lerp(LO, t * 0.75); for (const s of [-1, 1]) id.push(this.v(at[0] + dx * s * w * 0.5, at[1] - len * t, at[2] + dz * s * w * 0.5, dz * 0.8 + dx * s * 0.3, 0.5, dx * 0.8 + dz * s * 0.3, C, "vine", s * 0.5 + 0.5, t, sway * t)); if (old) this.i.push(old[0]!, old[1]!, id[1]!, old[0]!, id[1]!, id[0]!); old = id; } return this; }
  /** Grass: a few crossed cards. */
  tuft(at: V3, h: number, lo: string, hi: string, n = 2, sway = 0.45) { const a0 = this.r.next() * Math.PI; LO.set(lo); HI.set(hi); for (let k = 0; k < n; k++) { const a = a0 + (k / n) * Math.PI, dx = Math.cos(a) * h * 0.5, dz = Math.sin(a) * h * 0.5, id: number[] = []; for (const [s, t] of [[-1, 0], [1, 0], [1, 1], [-1, 1]] as const) { C.copy(LO).lerp(HI, t); id.push(this.v(at[0] + dx * s, at[1] + h * t, at[2] + dz * s, dx * s * 0.4, 1, dz * s * 0.4, C, "grass", s * 0.5 + 0.5, 1 - t, sway * t)); } this.i.push(id[0]!, id[1]!, id[2]!, id[0]!, id[2]!, id[3]!); } return this; }
  /** Trunks, roots and anything else without holes. */
  solid(g: THREE.BufferGeometry, at: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scale: number | V3 = 1) {
    const b = this.p.length / 3, p = g.attributes.position!, nn = g.attributes.normal!, c = g.attributes.color!, mt = g.attributes._mat, [cx, cy, cw, ch] = CELL.solid; Array.isArray(scale) ? S.set(...scale) : S.setScalar(scale); M.compose(A.set(...at), Q.setFromEuler(E.set(...rot)), S); const nm = new THREE.Matrix3().getNormalMatrix(M);
    for (let k = 0; k < p.count; k++) { A.fromBufferAttribute(p as THREE.BufferAttribute, k).applyMatrix4(M); B.fromBufferAttribute(nn as THREE.BufferAttribute, k).applyMatrix3(nm).normalize(); this.p.push(A.x, A.y, A.z); this.n.push(B.x, B.y, B.z); this.c.push(c.getX(k), c.getY(k), c.getZ(k)); this.t.push((cx + cw / 2) / N, (cy + ch / 2) / N); for (let q = 0; q < 4; q++) this.m.push(mt ? Math.round(mt.getComponent(k, q) * 255) : q ? 0 : 220); }
    if (g.index) for (let k = 0; k < g.index.count; k++) this.i.push(b + g.index.getX(k)); else for (let k = 0; k < p.count; k++) this.i.push(b + k); return this;
  }
  /** A trunk or root through a list of points: x, y, z, radius. */
  limb(pts: [number, number, number, number][], lo: string, hi: string, sides = 8, ridge = 0) {
    LO.set(lo); HI.set(hi); let old: number[] | null = null; const rr = this.r, ph = rr.next() * 6;
    for (let k = 0; k < pts.length; k++) { const a = pts[Math.max(0, k - 1)]!, b = pts[Math.min(pts.length - 1, k + 1)]!; D.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(); A.set(Math.abs(D.y) > 0.9 ? 1 : 0, Math.abs(D.y) > 0.9 ? 0 : 1, 0); B.crossVectors(D, A).normalize(); A.crossVectors(B, D); const id: number[] = [], [x, y, z, R] = pts[k]!; for (let s = 0; s <= sides; s++) { const w = (s / sides) * TAU, q = R * (1 + ridge * Math.sin(w * 5 + ph)), nx = A.x * Math.cos(w) + B.x * Math.sin(w), ny = A.y * Math.cos(w) + B.y * Math.sin(w), nz = A.z * Math.cos(w) + B.z * Math.sin(w); C.copy(LO).lerp(HI, clamp(0.5 + ny * 0.3 + ridge * 2.2 * Math.sin(w * 5 + ph) + rr.range(-0.12, 0.12))); id.push(this.v(x + nx * q, y + ny * q, z + nz * q, nx, ny, nz, C, "solid", 0.5, 0.5, 0, 0.9)); } if (old) for (let s = 0; s < sides; s++) this.i.push(old[s]!, old[s + 1]!, id[s + 1]!, old[s]!, id[s + 1]!, id[s]!); old = id; } return this;
  }
  geo() { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(this.t, 2)); g.setAttribute("_mat", new THREE.BufferAttribute(new Uint8Array(this.m), 4, true)); g.setIndex(this.i); g.computeBoundingSphere(); g.computeBoundingBox(); return g; }
}
