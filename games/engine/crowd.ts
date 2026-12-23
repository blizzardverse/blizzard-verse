import * as THREE from "three";
import { loadActor } from "./kit";
import { uber, type UberOpts } from "./gfx";
import { BONES, Rig, type Pose } from "./figure";
/**
 * Dozens of animated characters in one draw call. Each clip is played once at load time and every
 * vertex position is written to a texture; the GPU then blends between two rows of it per instance.
 */
export interface CrowdClip { start: number; n: number; dur: number; loop: boolean }
const C = new THREE.Color(), W = 1024, half = THREE.DataUtils.toHalfFloat;
export class Crowd {
  anim: THREE.InstancedBufferAttribute;
  constructor(public mesh: THREE.InstancedMesh, public clips: Record<string, CrowdClip>, public height: number) { this.anim = mesh.geometry.getAttribute("aAnim") as THREE.InstancedBufferAttribute; }
  /** Places one character. `t` is seconds into the clip, `flash` whitens it (hits). */
  put(i: number, m: THREE.Matrix4, clip: string, t: number, flash = 0) { const c = this.clips[clip]!, k = c.loop ? (((t / c.dur) % 1) + 1) % 1 * c.n : Math.min(0.9999, Math.max(0, t / c.dur)) * (c.n - 1), a = Math.floor(k); this.mesh.setMatrixAt(i, m); this.anim.setXYZW(i, c.start + a, c.start + (c.loop ? (a + 1) % c.n : Math.min(c.n - 1, a + 1)), k - a, flash); }
  /** Colours of one person: shirt, skin, hair, trousers. */
  wear(i: number, shirt: string, skin: string, hair: string, legs: string) { this.mesh.setColorAt(i, C.set(shirt)); const g = this.mesh.geometry; for (const [k, c] of [["aSkin", skin], ["aHair", hair], ["aLegs", legs]] as const) { C.set(c); (g.attributes[k] as THREE.InstancedBufferAttribute).setXYZ(i, C.r, C.g, C.b); g.attributes[k]!.needsUpdate = true; } this.mesh.instanceColor!.needsUpdate = true; }
  end(n: number) { this.mesh.count = n; this.mesh.visible = n > 0; this.mesh.instanceMatrix.needsUpdate = true; this.anim.needsUpdate = true; }
}
/** Everything a baked figure needs from its model: skinned geometry and, for each frame, the skinning matrices. */
function bake(src: THREE.BufferGeometry, clips: Record<string, CrowdClip>, total: number, frame: (k: string, f: number) => Float32Array, mat: THREE.Material, cap: number, bind = new THREE.Matrix4(), tint = false): Crowd {
  const P = src.attributes.position!, N = src.attributes.normal!, SI = src.attributes.skinIndex!, SW = src.attributes.skinWeight!, nv = P.count, rows = Math.ceil(nv / W), H = total * rows, pos = new Uint16Array(W * H * 4), nrm = new Uint16Array(W * H * 4), v = new THREE.Vector3(), n = new THREE.Vector3(), nb = new THREE.Matrix3().setFromMatrix4(bind), px = new Float32Array(nv * 3), nx = new Float32Array(nv * 3), idx = new Uint16Array(nv * 4), wt = new Float32Array(nv * 4); let top = 0;
  for (let i = 0; i < nv; i++) { v.fromBufferAttribute(P as THREE.BufferAttribute, i).applyMatrix4(bind).toArray(px, i * 3); n.fromBufferAttribute(N as THREE.BufferAttribute, i).applyMatrix3(nb).normalize().toArray(nx, i * 3); let t = 0; for (let k = 0; k < 4; k++) { idx[i * 4 + k] = SI.getComponent(i, k); const w = SW.getComponent(i, k); wt[i * 4 + k] = w; t += w; } for (let k = 0; k < 4; k++) wt[i * 4 + k]! /= t || 1; }
  for (const k in clips) {
    const c = clips[k]!;
    for (let f = 0; f < c.n; f++) {
      const B = frame(k, f), row = (c.start + f) * rows;
      for (let i = 0; i < nv; i++) { const x = px[i * 3]!, y = px[i * 3 + 1]!, z = px[i * 3 + 2]!, a = nx[i * 3]!, b = nx[i * 3 + 1]!, d = nx[i * 3 + 2]!; let X = 0, Y = 0, Z = 0, A = 0, C = 0, D = 0; for (let q = 0; q < 4; q++) { const w = wt[i * 4 + q]!; if (w < 0.004) continue; const m = idx[i * 4 + q]! * 16; X += w * (B[m]! * x + B[m + 4]! * y + B[m + 8]! * z + B[m + 12]!); Y += w * (B[m + 1]! * x + B[m + 5]! * y + B[m + 9]! * z + B[m + 13]!); Z += w * (B[m + 2]! * x + B[m + 6]! * y + B[m + 10]! * z + B[m + 14]!); A += w * (B[m]! * a + B[m + 4]! * b + B[m + 8]! * d); C += w * (B[m + 1]! * a + B[m + 5]! * b + B[m + 9]! * d); D += w * (B[m + 2]! * a + B[m + 6]! * b + B[m + 10]! * d); } const l = Math.hypot(A, C, D) || 1, o4 = ((row + Math.floor(i / W)) * W + (i % W)) * 4; pos[o4] = half(X); pos[o4 + 1] = half(Y); pos[o4 + 2] = half(Z); pos[o4 + 3] = half(1); nrm[o4] = half(A / l); nrm[o4 + 1] = half(C / l); nrm[o4 + 2] = half(D / l); if (Y > top) top = Y; }
    }
  }
  const tex = (d: Uint16Array) => { const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; }, tp = tex(pos), tn = tex(nrm);
  const g = new THREE.BufferGeometry(); for (const a of ["position", "normal", "color", "_mat", ...(tint ? ["_part"] : [])]) if (src.attributes[a]) g.setAttribute(a, src.attributes[a]!); g.setIndex(src.index); g.setAttribute("aAnim", new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage)); if (tint) for (const a of ["aSkin", "aHair", "aLegs"]) g.setAttribute(a, new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
  /* `_part` says which of an instance's own colours a surface takes: shirt, skin, hair or trousers. */
  const own = "vColor.rgb=color.rgb*(_part<.5?vec3(1.):_part<1.5?instanceColor.rgb:_part<2.5?aSkin:_part<3.5?aHair:aLegs);";
  const head = `uniform highp sampler2D vatP,vatN; attribute vec4 aAnim; varying float vFlash;${tint ? " attribute float _part; attribute vec3 aSkin,aHair,aLegs;" : ""}\nvec3 vat(highp sampler2D s,float r){ int v=gl_VertexID; return texelFetch(s,ivec2(v%${W},int(r+.5)*${rows}+v/${W}),0).xyz; }\n`, patch = (m: THREE.Material, depth = false) => { const old = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m); m.onBeforeCompile = (s, r) => { old?.call(m, s, r); s.uniforms.vatP = { value: tp }; s.uniforms.vatN = { value: tn }; s.vertexShader = head + s.vertexShader.replace("#include <beginnormal_vertex>", "vec3 objectNormal=normalize(mix(vat(vatN,aAnim.x),vat(vatN,aAnim.y),aAnim.z));").replace("#include <begin_vertex>", "vec3 transformed=mix(vat(vatP,aAnim.x),vat(vatP,aAnim.y),aAnim.z); vFlash=aAnim.w;"); if (tint && !depth) s.vertexShader = s.vertexShader.replace("#include <color_vertex>", "#include <color_vertex>\n" + own); if (!depth) s.fragmentShader = "varying float vFlash;\n" + s.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(1.,.86,.7)*vFlash;"); }; m.customProgramCacheKey = () => `vat${rows}${tint ? "t" : ""}${depth ? "d" : ""}${key ? key() : ""}`; };
  patch(mat); if (mat.userData.lo) patch(mat.userData.lo as THREE.Material); const mesh = new THREE.InstancedMesh(g, mat, cap); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); if (tint) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.count = 0; const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); patch(dm, true); mesh.customDepthMaterial = dm; return new Crowd(mesh, clips, top);
}
export async function loadCrowd(name: string, cap: number, spec: Record<string, { clip: string; frames: number; loop?: boolean; from?: number; to?: number }>, o: UberOpts & { /** Changes to the model before it is baked. */ tweak?: (g: THREE.BufferGeometry) => void } = {}): Promise<Crowd> {
  const { tweak, ...look } = o, actor = await loadActor(name, look); tweak?.(actor.mesh.geometry); let total = 0, at = ""; const clips: Record<string, CrowdClip> = {}, sk = actor.mesh.skeleton;
  for (const k in spec) { const s = spec[k]!, d = actor.length(s.clip); clips[k] = { start: total, n: s.frames, dur: (s.to ?? d) - (s.from ?? 0), loop: !!s.loop }; total += s.frames; }
  return bake(actor.mesh.geometry, clips, total, (k, f) => { const s = spec[k]!; if (at !== k) { at = k; actor.mixer.stopAllAction(); actor.name = ""; actor.cur = null; actor.play(s.clip, { once: !s.loop, restart: true }); } actor.mixer.setTime((s.from ?? 0) + (f / (s.loop ? s.frames : s.frames - 1)) * clips[k]!.dur * 0.9999); actor.root.updateMatrixWorld(true); sk.update(); return sk.boneMatrices as Float32Array; }, actor.mesh.material as THREE.Material, cap, actor.mesh.bindMatrix);
}
/** Many people from one `dress()`, each with colours of their own (see `wear`). A clip is a pose for every second of its length. */
export function people(geo: THREE.BufferGeometry, cap: number, spec: Record<string, { dur: number; frames: number; loop?: boolean; pose: (t: number) => Pose }>, look: UberOpts = {}): Crowd {
  const rig = new Rig(), B = new Float32Array(BONES.length * 16), clips: Record<string, CrowdClip> = {}; let total = 0; for (const k in spec) { const s = spec[k]!; clips[k] = { start: total, n: s.frames, dur: s.dur, loop: !!s.loop }; total += s.frames; }
  return bake(geo, clips, total, (k, f) => { const s = spec[k]!; rig.solve(s.pose((f / (s.loop ? s.frames : s.frames - 1)) * s.dur)); return rig.matrices(B); }, uber({ kit: true, ...look }), cap, undefined, true);
}
