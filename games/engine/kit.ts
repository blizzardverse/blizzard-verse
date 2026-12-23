import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { uber, type UberOpts } from "./gfx";
import { grab } from "./net";

const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
export const base = new URL("./", document.baseURI).href;
declare const __ASSETS__: string;
/** Shared files are versioned by content, so they can be cached for a year. */
export const asset = (p: string) => new URL(`../_a/${p}?v=${__ASSETS__}`, base).href;
const model = async (p: string) => loader.parseAsync(await grab(asset(p)), "");

const toFloat = (a: any, size: number) => { const n = a.count, o = new Float32Array(n * size); for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) o[i * size + k] = a.getComponent(i, k); return new THREE.BufferAttribute(o, size); };
const toByte = (a: any) => { const n = a.count, o = new Uint8Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) o[i * 4 + k] = Math.round(a.getComponent(i, k) * 255); return new THREE.BufferAttribute(o, 4, true); };
/** Decodes a quantised mesh into plain attributes that can be merged and instanced. */
function plain(mesh: THREE.Mesh, m: THREE.Matrix4) {
  const g = mesh.geometry, o = new THREE.BufferGeometry(); o.setAttribute("position", toFloat(g.attributes.position, 3)); o.setAttribute("normal", toFloat(g.attributes.normal, 3)); o.setAttribute("color", toFloat(g.attributes.color, 3)); if (g.attributes._mat) o.setAttribute("_mat", toByte(g.attributes._mat));
  if (g.index) o.setIndex(new THREE.BufferAttribute(new Uint32Array(g.index.array), 1)); o.applyMatrix4(m); o.computeBoundingBox(); o.computeBoundingSphere(); return o;
}
export interface Model { geo: THREE.BufferGeometry; size: THREE.Vector3; box: THREE.Box3; parts: { name: string; geo: THREE.BufferGeometry; at: THREE.Vector3 }[] }
export interface Placement { geo: THREE.BufferGeometry; at?: [number, number, number]; rot?: [number, number, number]; scale?: number | [number, number, number]; tint?: THREE.ColorRepresentation }

export class Kit {
  models = new Map<string, Model>(); mat = uber({ kit: true }); private mats = new Map<string, THREE.MeshStandardMaterial>();
  get(name: string): Model { const m = this.models.get(name); if (!m) throw new Error(`model "${name}" is not in this kit`); return m; }
  has(name: string) { return this.models.has(name); }
  geo(name: string) { return this.get(name).geo; }
  names(re: RegExp) { return [...this.models.keys()].filter((n) => re.test(n)).sort(); }
  /** A material variant for kit geometry (snow, surface detail, tint…), cached by options. */
  variant(o: UberOpts) { const k = JSON.stringify(o); let m = this.mats.get(k); if (!m) this.mats.set(k, (m = uber({ kit: true, ...o }))); return m; }
  mesh(name: string, mat: THREE.Material = this.mat, shadow = true) {
    const m = this.get(name), g = new THREE.Mesh(m.geo, mat); g.castShadow = g.receiveShadow = shadow;
    for (const p of m.parts) { const c = new THREE.Mesh(p.geo, mat); c.position.copy(p.at); c.name = p.name; c.castShadow = shadow; g.add(c); } return g;
  }
  instanced(name: string, count: number, mat: THREE.Material = this.mat, shadow = true) { return instanced(this.geo(name), mat, count, shadow); }
}
export function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, count: number, shadow = true) { const i = new THREE.InstancedMesh(geo, mat, count); i.castShadow = i.receiveShadow = shadow; i.instanceMatrix.setUsage(THREE.DynamicDrawUsage); i.frustumCulled = false; i.count = 0; return i; }

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
/** Fuses many static models into one draw call. This is what keeps busy scenes smooth on phones. */
export function fuse(list: Placement[], uv = false): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  for (const p of list) {
    const g = p.geo.clone(); for (const k of Object.keys(g.attributes)) if (!["position", "normal", "color", uv ? "uv" : "_mat"].includes(k)) g.deleteAttribute(k); const n = g.attributes.position.count;
    if (!g.attributes.color) g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3)); if (!uv && !g.attributes._mat) g.setAttribute("_mat", new THREE.BufferAttribute(new Uint8Array(n * 4).map((_, i) => (i % 4 === 0 ? 200 : 0)), 4, true)); if (!g.index) g.setIndex([...Array(n).keys()]); else if (!(g.index.array instanceof Uint32Array)) g.setIndex(new THREE.BufferAttribute(new Uint32Array(g.index.array), 1));
    const s = p.scale ?? 1; Array.isArray(s) ? S.set(...s) : S.setScalar(s); g.applyMatrix4(M.compose(P.set(...(p.at ?? [0, 0, 0])), Q.setFromEuler(E.set(...(p.rot ?? [0, 0, 0]))), S));
    if (p.tint) { C.set(p.tint); const c = g.attributes.color as THREE.BufferAttribute; for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * C.r, c.getY(i) * C.g, c.getZ(i) * C.b); } out.push(g);
  }
  const g = mergeGeometries(out)!; for (const o of out) o.dispose(); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
}
/** Gives a plain three.js geometry the same vertex data as kit models: colour, roughness, metalness, glow, sway. */
export function paint(g: THREE.BufferGeometry, color: THREE.ColorRepresentation | ((x: number, y: number, z: number, n: THREE.Vector3) => THREE.ColorRepresentation), look: [number, number, number, number] = [0.8, 0, 0, 0]) {
  const n = g.attributes.position.count, c = new Float32Array(n * 3), m = new Uint8Array(n * 4), v = new THREE.Vector3(), p = g.attributes.position, nn = g.attributes.normal;
  for (let i = 0; i < n; i++) { if (typeof color === "function") { v.set(nn.getX(i), nn.getY(i), nn.getZ(i)); C.set(color(p.getX(i), p.getY(i), p.getZ(i), v)); } else if (i === 0) C.set(color); c[i * 3] = C.r; c[i * 3 + 1] = C.g; c[i * 3 + 2] = C.b; for (let k = 0; k < 4; k++) m[i * 4 + k] = look[k]! * 255; }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3)); g.setAttribute("_mat", new THREE.BufferAttribute(m, 4, true)); return g;
}
export const place = (m: THREE.InstancedMesh, i: number, x: number, y: number, z: number, s: number | [number, number, number] = 1, rx = 0, ry = 0, rz = 0) => { Array.isArray(s) ? S.set(...s) : S.setScalar(s); m.setMatrixAt(i, M.compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S)); };

/** Draws many placements of a few models with one call each. Refill it whenever the world changes. */
export class Field {
  sets = new Map<string, THREE.InstancedMesh>(); group = new THREE.Group();
  constructor(private mat: THREE.Material) {}
  define(key: string, geo: THREE.BufferGeometry, cap: number, o: { shadow?: boolean; mat?: THREE.Material } = {}) { const m = instanced(geo, o.mat ?? this.mat, cap, o.shadow !== false); m.name = key; this.sets.set(key, m); this.group.add(m); return this; }
  begin() { for (const m of this.sets.values()) m.count = 0; }
  put(key: string, m: THREE.Matrix4) { const s = this.sets.get(key); if (!s) throw new Error("no set " + key); if (s.count < s.instanceMatrix.count) s.setMatrixAt(s.count++, m); }
  end() { for (const m of this.sets.values()) if (m.count) { const a = m.instanceMatrix; a.clearUpdateRanges(); a.addUpdateRange(0, m.count * 16); a.needsUpdate = true; } }
}
const jobs = new Map<string, Promise<any>>();
const once = <T>(k: string, f: () => Promise<T>): Promise<T> => { let p = jobs.get(k); if (!p) jobs.set(k, (p = f())); return p; };
export const loadKit = (name: string): Promise<Kit> => once("kit:" + name, async () => {
  const g = await model(`kits/${name}.glb`), kit = new Kit(); g.scene.updateMatrixWorld(true);
  for (const n of g.scene.children) {
    const nm = n.userData.name ?? n.name, own = (n as THREE.Mesh).isMesh ? plain(n as THREE.Mesh, n.matrixWorld) : new THREE.BufferGeometry(), parts: Model["parts"] = [], box = new THREE.Box3(); if (own.boundingBox) box.copy(own.boundingBox);
    for (const c of n.children) if ((c as THREE.Mesh).isMesh) { const at = c.position.clone(), pg = plain(c as THREE.Mesh, new THREE.Matrix4().compose(new THREE.Vector3(), c.quaternion, c.scale)); const pc = pg.boundingBox!.getCenter(new THREE.Vector3()); pg.translate(-pc.x, -pc.y, -pc.z); pg.computeBoundingSphere(); parts.push({ name: String(c.userData.name ?? c.name).split("#").pop()!, geo: pg, at: at.add(pc) }); box.union(pg.boundingBox!.clone().translate(at)); }
    kit.models.set(nm, { geo: own, size: box.getSize(new THREE.Vector3()), box, parts });
  }
  return kit;
});

/* ------------------------------- characters ------------------------------- */
export class Actor {
  root = new THREE.Group(); mixer: THREE.AnimationMixer; cur: THREE.AnimationAction | null = null; name = ""; private acts = new Map<string, THREE.AnimationAction>();
  constructor(public rig: THREE.Object3D, public mesh: THREE.SkinnedMesh, private clips: Map<string, THREE.AnimationClip>) { this.root.name = "actor"; this.root.add(rig); this.mixer = new THREE.AnimationMixer(rig); }
  play(name: string, o: { fade?: number; speed?: number; once?: boolean; restart?: boolean; at?: number } = {}) {
    if (this.name === name && !o.restart) { if (this.cur && o.speed) this.cur.timeScale = o.speed; return this.cur; }
    let a = this.acts.get(name); if (!a) { const c = this.clips.get(name); if (!c) { console.warn("missing clip", name); return null; } a = this.mixer.clipAction(c); this.acts.set(name, a); }
    a.reset(); a.enabled = true; a.setEffectiveWeight(1); a.timeScale = o.speed ?? 1; a.setLoop(o.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = !!o.once; if (o.at) a.time = o.at; a.play(); if (this.cur && this.cur !== a) this.cur.crossFadeTo(a, o.fade ?? 0.14, false); this.cur = a; this.name = name; return a;
  }
  length(name: string) { return this.clips.get(name)?.duration ?? 0; }
  bone(name: string) { return this.rig.getObjectByName(name.replace(".", "")) ?? this.rig.getObjectByName(name) ?? this.rig; }
  update(dt: number) { this.mixer.update(dt); }
}
export const loadAnims = () => once("anims", async () => { const g = await model("chars/anims.glb"); return new Map(g.animations.map((a) => [a.name, a] as const)); });
export async function loadActor(name: string, o: UberOpts = {}): Promise<Actor> {
  const [g, clips] = await Promise.all([model(`chars/${name}.glb`), loadAnims()]); let mesh: THREE.SkinnedMesh | null = null; g.scene.traverse((n) => { if ((n as THREE.SkinnedMesh).isSkinnedMesh) mesh = n as THREE.SkinnedMesh; });
  const m = mesh as unknown as THREE.SkinnedMesh; m.material = uber({ kit: true, ...o }); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; return new Actor(g.scene, m, clips);
}
