import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { paint } from "./kit";
type C = THREE.ColorRepresentation; type Look = [number, number, number, number];
/** Surface looks: roughness, metalness, glow (0.5 or less = lights that come on at night, above = always on), sway. */
export const LK: Record<string, Look> = { matte: [0.88, 0, 0, 0], soft: [0.65, 0, 0, 0], paint: [0.3, 0.2, 0, 0], gloss: [0.14, 0.05, 0, 0], glass: [0.06, 0.4, 0, 0], window: [0.07, 0.35, 0.5, 0], metal: [0.34, 0.85, 0, 0], gold: [0.24, 1, 0, 0], lamp: [0.4, 0, 1, 0], glowy: [0.4, 0, 0.78, 0], leaf: [0.85, 0, 0, 1] };
/** Painted primitives that can be fused with kit models into single draw calls. */
export const G = {
  box: (w: number, h: number, d: number, c: C, look: Look = LK.soft!, r = 0, seg = 2) => paint(r ? new RoundedBoxGeometry(w, h, d, seg, r) : new THREE.BoxGeometry(w, h, d), c, look),
  cyl: (rt: number, rb: number, h: number, n: number, c: C, look: Look = LK.soft!, open = false) => paint(new THREE.CylinderGeometry(rt, rb, h, n, 1, open), c, look),
  sph: (r: number, w: number, h: number, c: C, look: Look = LK.soft!) => paint(new THREE.SphereGeometry(r, w, h), c, look),
  ico: (r: number, d: number, c: C, look: Look = LK.matte!) => paint(new THREE.IcosahedronGeometry(r, d), c, look),
  cone: (r: number, h: number, n: number, c: C, look: Look = LK.matte!) => paint(new THREE.ConeGeometry(r, h, n), c, look),
  tor: (r: number, t: number, a: number, b: number, c: C, look: Look = LK.soft!, arc = Math.PI * 2) => paint(new THREE.TorusGeometry(r, t, a, b, arc), c, look),
  plane: (w: number, h: number, c: C, look: Look = LK.matte!, sx = 1, sy = 1) => paint(new THREE.PlaneGeometry(w, h, sx, sy).rotateX(-Math.PI / 2), c, look),
  lathe: (pts: [number, number][], n: number, c: C, look: Look = LK.soft!) => paint(new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(...p)), n), c, look),
  dome: (r: number, w: number, h: number, c: C, look: Look = LK.soft!, to = Math.PI / 2) => paint(new THREE.SphereGeometry(r, w, h, 0, Math.PI * 2, 0, to), c, look),
  /** A smooth-edged patch lying on an ellipsoid (belly on a body, mask on a face). `yaw` and `pitch` aim it, `ax` and `ay` are its angular radii. */
  patch: (r: [number, number, number], yaw: number, pitch: number, ax: number, ay: number, c: C, look: Look = LK.soft!, n = 16, m = 3) => {
    const f = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)), u = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), v = f.clone().cross(u), pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    const put = (d: THREE.Vector3, k: number) => { pos.push(d.x * r[0] * k, d.y * r[1] * k, d.z * r[2] * k); const q = new THREE.Vector3(d.x / r[0], d.y / r[1], d.z / r[2]).normalize(); nor.push(q.x, q.y, q.z); uv.push(0, 0); }; put(f, 1.03);
    for (let j = 1; j <= m; j++) for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, X = Math.cos(a) * ax, Y = Math.sin(a) * ay, l = Math.hypot(X, Y), t = (l * j) / m; put(f.clone().multiplyScalar(Math.cos(t)).addScaledVector(u, (X / l) * Math.sin(t)).addScaledVector(v, (Y / l) * Math.sin(t)), j === m ? 1.016 : 1.03); const b = 1 + (j - 1) * n, k = (i + 1) % n; if (j === 1) idx.push(0, 1 + i, 1 + k); else idx.push(b - n + i, b + i, b + k, b - n + i, b + k, b - n + k); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return paint(g, c, look);
  },
  extrude: (s: THREE.Shape, depth: number, c: C, look: Look = LK.soft!, bevel = 0.04) => { const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 10 }); g.translate(0, 0, -depth / 2); return paint(g, c, look); },
};
/** Collectable coin with a raised star, used across the runner games. */
export function coinGeo(r = 0.42, color = "#ffc02e") {
  const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2, q = (i % 2 ? 0.26 : 0.58) * r; i ? s.lineTo(Math.cos(a) * q, Math.sin(a) * q) : s.moveTo(Math.cos(a) * q, Math.sin(a) * q); }
  return { rim: G.cyl(r, r, 0.12, 22, color, [0.22, 0.95, 0.56, 0]).rotateX(Math.PI / 2), star: G.extrude(s, 0.15, "#ffe38a", [0.2, 0.9, 0.6, 0], 0.015) };
}
