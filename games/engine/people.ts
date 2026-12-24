import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import info from "./people.json";
import { Body, NB, type V3 } from "./body";
import { asset } from "./kit";
import { uber, type Tier } from "./gfx";
import { grab, within } from "./net";
/* Lifelike people for a sports field. Everyone of one build is a single draw call: the bones of all people lie in one small texture, the graphics chip bends the skin.
   Each person has a head, a skin tone, a name and number of their own; a side has one painted picture with its colours. Three levels of detail, chosen for each person by the height on screen. */
const Z = { shirt: 1, sleeve: 2, trousers: 3, collar: 4, arm: 5, shoe: 6, helmet: 7, grille: 8, strap: 9, pad: 10, lining: 11, glove: 12, palm: 13, band: 14, kback: 15, rubber: 16, kcuff: 17, cap: 18, peak: 19, capin: 20, hat: 21, hatband: 22, hatin: 23, batf: 24, batb: 25, grip: 26 } as const;
export type Build = "fielder" | "batter" | "keeper" | "umpire";
export interface Strip { shirt: string; sleeve?: string; trousers?: string; collar?: string; /** Second colour: panels, hoops, band. */ trim: string; /** Shirt pattern. */ cut?: "plain" | "panels" | "sash" | "yoke" | "fade" | "hoop" | "split"; /** Name on the chest and colour of all lettering. */ text: string; ink: string; cap?: string; peak?: string; helmet?: string; pad?: string; glove?: string; shoe?: string; grip?: string }
/** What a person looks like. */
export interface Look { build: Build; side: 0 | 1; head: number; /** Skin against the photographed face: 1 as it is, below 1 darker. */ tone?: [number, number, number]; hat?: "cap" | "sun" | "none"; /** Cell with the name and number. */ cell?: number; size?: number }
export const HEADS = info.heads as unknown as { who: string; bare: number; tone: [number, number, number] }[];
const FAM = ["fielder", "batter", "keeper", "umpire", "sunhat", ...HEADS.map((_, i) => `head${i}`)], CELLS = [4, 6] as const, C = new THREE.Color();
/** Lettering is pressed on by where the cloth lies on the body at rest, not by the picture, whose seams would cut it: squares of these metres on back and chest. */
const BACK = { w: 0.34, top: 1.44 }, CHEST = { w: 0.24, top: 1.352 };
const lin = (c: string) => { C.set(c); return [C.r, C.g, C.b] as V3; };

export class Person {
  body = new Body(); x = 0; y = 0; z = 0; yaw = 0; on = true; /** Height on screen in pixels and level of detail, from the last frame. */ px = 0; lod = 2; seen = false; /** Bat, helmet and hat may be taken off. */ bat = true; hatOn = true;
  constructor(public look: Look, public row: number) {}
  at(x: number, z: number, yaw = this.yaw, y = this.y) { this.x = x; this.z = z; this.yaw = yaw; this.y = y; return this; }
  /** From the person's own space into the world. */
  world(v: V3): V3 { const s = this.look.size ?? 1, c = Math.cos(this.yaw), n = Math.sin(this.yaw); return [this.x + s * (v[0] * c + v[2] * n), this.y + s * v[1], this.z + s * (v[2] * c - v[0] * n)]; }
  local(v: V3): V3 { const s = 1 / (this.look.size ?? 1), c = Math.cos(this.yaw), n = Math.sin(this.yaw), x = v[0] - this.x, z = v[2] - this.z; return [s * (x * c - z * n), s * (v[1] - this.y), s * (x * n + z * c)]; }
}

const VERT = /* glsl */ `
uniform highp sampler2D uBones; attribute vec4 skinIndex; attribute vec4 skinWeight; attribute vec4 _look; attribute vec4 aWho; attribute vec3 aTone; varying vec4 vLook; varying vec3 vTone,vSpot; vec4 bA,bB,bC;
void bones(){ int y=int(aWho.x+.5); vec4 w=skinWeight; ivec4 j=ivec4(skinIndex+.5)*3;
#ifdef TWO_BONES
w.zw=vec2(0.); w/=w.x+w.y;
#else
w/=w.x+w.y+w.z+w.w;
#endif
bA=texelFetch(uBones,ivec2(j.x,y),0)*w.x; bB=texelFetch(uBones,ivec2(j.x+1,y),0)*w.x; bC=texelFetch(uBones,ivec2(j.x+2,y),0)*w.x;
if(w.y>0.){ bA+=texelFetch(uBones,ivec2(j.y,y),0)*w.y; bB+=texelFetch(uBones,ivec2(j.y+1,y),0)*w.y; bC+=texelFetch(uBones,ivec2(j.y+2,y),0)*w.y; }
#ifndef TWO_BONES
if(w.z>0.){ bA+=texelFetch(uBones,ivec2(j.z,y),0)*w.z; bB+=texelFetch(uBones,ivec2(j.z+1,y),0)*w.z; bC+=texelFetch(uBones,ivec2(j.z+2,y),0)*w.z; }
if(w.w>0.){ bA+=texelFetch(uBones,ivec2(j.w,y),0)*w.w; bB+=texelFetch(uBones,ivec2(j.w+1,y),0)*w.w; bC+=texelFetch(uBones,ivec2(j.w+2,y),0)*w.w; }
#endif
}
`;
const BEGIN = /* glsl */ `vec4 pp=vec4(position,1.); vec3 transformed=vec3(dot(bA,pp),dot(bB,pp),dot(bC,pp)); { int part=int(_look.w*255.+.5), hide=int(aWho.z+.5); if((part==1&&(hide&1)==1)||(part==4&&(hide&2)==2)) transformed=vec3(0.,-50.,0.); }`;

/** Makes a surface follow the bones; colour comes from detail picture x painted picture x the person's own skin. */
function wear(m: THREE.Material, u: Record<string, THREE.IUniform>, depth = false) {
  const old = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m);
  m.onBeforeCompile = (s, r) => {
    old?.call(m, s, r); Object.assign(s.uniforms, u);
    s.vertexShader = VERT + s.vertexShader.replace("#include <beginnormal_vertex>", "bones(); vec3 objectNormal=normalize(vec3(dot(bA.xyz,normal),dot(bB.xyz,normal),dot(bC.xyz,normal)));").replace("#include <begin_vertex>", (depth ? "bones(); " : "") + BEGIN + " vLook=_look; vTone=aTone; vSpot=vec3(position.xy,aWho.y);"); if (depth) return;
    s.fragmentShader = "uniform sampler2D uPaint,uNames; uniform vec3 uInk,uShirt; uniform float uWet,uMark; varying vec4 vLook; varying vec3 vTone,vSpot; float skinK;\n" + s.fragmentShader
      .replace("#include <map_fragment>", /* glsl */ `vec4 sh=texture2D(map,vMapUv); vec3 pt=texture2D(uPaint,vMapUv).rgb; skinK=step(.5,vLook.z);
if(uMark>-.5&&vMapUv.x>.17&&vMapUv.x<.33&&vMapUv.y>.19&&vMapUv.y<.89){ bool bk=vMapUv.y>.53; float c=bk?floor(vSpot.z+.5):uMark; vec2 q=bk?vec2(.5-vSpot.x/${BACK.w},(${BACK.top}-vSpot.y)/${BACK.w}):vec2(.5+vSpot.x/${CHEST.w},(${CHEST.top}-vSpot.y)/${CHEST.w});
if(c>-.5&&min(q.x,q.y)>0.&&max(q.x,q.y)<1.){ vec2 n=vec2(mod(c,${CELLS[0]}.),floor(c/${CELLS[0]}.)); float a=texture2D(uNames,vec2((n.x+q.x)/${CELLS[0]}.,1.-(n.y+q.y)/${CELLS[1]}.),-.5).r; vec3 lw=vec3(.2126,.7152,.0722); float l=log(dot(pt,lw)+.05); pt=mix(pt,abs(l-log(dot(uInk,lw)+.05))<abs(l-log(dot(uShirt,lw)+.05))?uShirt:uInk,a); } }
diffuseColor.rgb*=sh.rgb*pt*mix(vec3(1.),vTone,skinK); diffuseColor.rgb*=1.-uWet*.32*(1.-skinK);`)
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\n#ifndef LITE\nroughnessFactor=mix(vLook.x,vLook.x*.55,uWet); metalnessFactor=vLook.y;\n#endif")
      /* Light goes a little way into skin: the edge of the shadow is soft and red. */
      .replace("#include <lights_fragment_end>", /* glsl */ `#include <lights_fragment_end>
#if !defined(LITE) && NUM_DIR_LIGHTS > 0
if(skinK>.5){ float nl=dot(normal,directionalLights[0].direction); float w=smoothstep(-.35,.25,nl)*(1.-smoothstep(.0,.55,nl)); reflectedLight.directDiffuse+=directionalLights[0].color*diffuseColor.rgb*vec3(.085,.022,.012)*w; }
#endif`);
  };
  m.customProgramCacheKey = () => `people${depth ? "D" : ""}${key ? key() : ""}`;
}

interface Group { geo: THREE.InstancedBufferGeometry[]; mesh: THREE.Mesh[]; shade: THREE.Mesh; who: Float32Array[]; tone: Float32Array[]; n: number[]; sw: Float32Array; st: Float32Array; sn: number }
export class People {
  root = new THREE.Group(); list: Person[] = []; /** Bone rows, twelve numbers a bone. */ data: Float32Array; static STRIDE = NB * 12; private tex: THREE.DataTexture; private groups: Record<string, Group> = {}; private paint: THREE.CanvasTexture[] = []; private names: THREE.CanvasTexture; private nctx: CanvasRenderingContext2D; private zones: Uint8Array; private zw = 0; private zh = 0; private ink = [{ value: new THREE.Color(1, 1, 1) }, { value: new THREE.Color(1, 1, 1) }]; private cloth = [{ value: new THREE.Color(1, 1, 1) }, { value: new THREE.Color(1, 1, 1) }]; wet = { value: 0 }; private frustum = new THREE.Frustum(); private pm = new THREE.Matrix4(); private ball = new THREE.Sphere(); tris = 0; private slots: { uPaint: THREE.IUniform }[] = [];
  /** Loads models and pictures once; `cap` people at most. */
  static async load(cap = 40): Promise<People> {
    const pic = (f: string, srgb: boolean) => new THREE.TextureLoader().loadAsync(asset(`people/${f}`)).then((t) => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; });
    const soft = (f: string) => within(pic(f, false).catch(() => null), 15_000, null), loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    const [glb, cloth, clothN, heads, headsN, ump, umpN, zones] = await Promise.all([grab(asset("people/cricket.glb")).then((b) => loader.parseAsync(b, "")), pic("cloth.webp", true), soft("cloth-n.avif"), pic("heads.webp", true), soft("heads-n.avif"), pic("umpire.webp", true), soft("umpire-n.avif"), pic("zones.png", false), within(Promise.resolve(document.fonts?.load("820 condensed 40px BVD")).catch(() => null), 6_000, null)]);
    return new People(glb.scene, { cloth, clothN, heads, headsN, ump, umpN }, zones.image as HTMLImageElement, cap);
  }
  private constructor(scene: THREE.Object3D, t: Record<"cloth" | "heads" | "ump", THREE.Texture> & Record<"clothN" | "headsN" | "umpN", THREE.Texture | null>, zones: HTMLImageElement, private cap: number) {
    this.data = new Float32Array(NB * 3 * cap * 4); this.tex = new THREE.DataTexture(this.data, NB * 3, cap, THREE.RGBAFormat, THREE.FloatType); this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter; this.tex.needsUpdate = true;
    { const c = document.createElement("canvas"); c.width = this.zw = zones.width; c.height = this.zh = zones.height; const x = c.getContext("2d", { willReadFrequently: true })!; x.drawImage(zones, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; this.zones = new Uint8Array(c.width * c.height); for (let i = 0; i < this.zones.length; i++) this.zones[i] = d[i * 4]!; }
    { const c = document.createElement("canvas"); c.width = CELLS[0] * 256; c.height = CELLS[1] * 256; this.nctx = c.getContext("2d")!; this.names = new THREE.CanvasTexture(c); this.names.anisotropy = 4; }
    const one = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); one.needsUpdate = true; const straw = new THREE.DataTexture(new Uint8Array([244, 240, 228, 255]), 1, 1); straw.colorSpace = THREE.SRGBColorSpace; straw.needsUpdate = true;
    const white = { value: new THREE.Color(1, 1, 1) }, mat = (map: THREE.Texture, normalMap: THREE.Texture | null, paint: THREE.Texture, own: 0 | 1 | -1, scale = 1) => { const m = uber({ map, normalMap, normalScale: scale, rough: 1, rim: true }), uPaint = { value: paint }; const u = { uBones: { value: this.tex }, uPaint, uNames: { value: this.names }, uInk: this.ink[own] ?? white, uShirt: this.cloth[own] ?? white, uMark: { value: own < 0 ? -1 : 22 + own }, uWet: this.wet }; wear(m, u); wear(m.userData.lo as THREE.Material, u); this.slots.push({ uPaint }); return m; };
    const side = [mat(t.cloth, t.clothN, one, 0), mat(t.cloth, t.clothN, one, 1)], ump = mat(t.ump, t.umpN, one, -1), head = mat(t.heads, t.headsN, one, -1, 0.9), straws = mat(t.cloth, t.clothN, straw, -1);
    const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); dm.defines = { TWO_BONES: "" }; wear(dm, { uBones: { value: this.tex } }, true);
    const src = new Map<string, THREE.BufferGeometry>(); scene.updateMatrixWorld(true); scene.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const g = m.geometry, P = g.attributes.position!, v = new THREE.Vector3(), f = new Float32Array(P.count * 3); for (let i = 0; i < P.count; i++) v.set(P.getX(i), P.getY(i), P.getZ(i)).applyMatrix4(m.matrixWorld).toArray(f, i * 3); g.setAttribute("position", new THREE.BufferAttribute(f, 3)); src.set(m.name || o.parent!.name, g); });
    const inst = (g: THREE.BufferGeometry) => { const o = new THREE.InstancedBufferGeometry(); for (const k in g.attributes) o.setAttribute(k, g.attributes[k]!); o.setIndex(g.index); const who = new Float32Array(cap * 4), tone = new Float32Array(cap * 3).fill(1); o.setAttribute("aWho", new THREE.InstancedBufferAttribute(who, 4).setUsage(THREE.DynamicDrawUsage)); o.setAttribute("aTone", new THREE.InstancedBufferAttribute(tone, 3).setUsage(THREE.DynamicDrawUsage)); o.instanceCount = 0; o.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4); return { o, who, tone }; };
    const add = (key: string, fam: string, m: THREE.Material) => {
      const g: Group = { geo: [], mesh: [], shade: null as any, who: [], tone: [], n: [0, 0, 0], sw: null as any, st: null as any, sn: 0 };
      for (let l = 0; l < 3; l++) { const s = src.get(`${fam}_${l}`) ?? src.get(`${fam}${l}`)!, i = inst(s), mesh = new THREE.Mesh(i.o, m); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.visible = false; g.geo.push(i.o); g.who.push(i.who); g.tone.push(i.tone); g.mesh.push(mesh); this.root.add(mesh); }
      /* Shadows come from the lightest model, drawn only into the shadow map. */
      const i = inst(src.get(`${fam}_2`) ?? src.get(`${fam}2`)!), c = new THREE.Mesh(i.o, m); c.frustumCulled = false; c.castShadow = true; c.customDepthMaterial = dm; c.onBeforeShadow = () => { i.o.instanceCount = g.sn; }; c.onBeforeRender = () => { i.o.instanceCount = 0; }; g.shade = c; g.sw = i.who; g.st = i.tone; this.root.add(c); this.groups[key] = g;
    };
    for (const s of [0, 1]) for (const f of ["fielder", "batter", "keeper"]) add(`${f}:${s}`, f, side[s]!); for (const s of [0, 1]) add(`sunhat:${s}`, "sunhat", side[s]!); add("umpire", "umpire", ump); add("sunhat:u", "sunhat", straws); HEADS.forEach((_, i) => add(`head${i}`, `head${i}`, head));
  }
  add(look: Look) { const p = new Person(look, this.list.length); if (p.row >= this.cap) throw new Error("too many people"); this.list.push(p); return p; }
  /** Paints the clothes of a side: one flat colour a zone, the pattern of the shirt, the name on the chest. */
  strip(side: 0 | 1, s: Strip) {
    const W = this.zw, H = this.zh, c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d")!, im = x.createImageData(W, H), d = new Uint32Array(im.data.buffer), rgb = (h: string) => { C.set(h).convertLinearToSRGB(); return [C.r * 255, C.g * 255, C.b * 255] as V3; }, pack = (v: V3) => (255 << 24) | (Math.round(v[2]) << 16) | (Math.round(v[1]) << 8) | Math.round(v[0]);
    const shirt = rgb(s.shirt), trim = rgb(s.trim), sleeve = rgb(s.sleeve ?? s.shirt), pal = new Array<V3>(32).fill([200, 200, 200]), set = (k: keyof typeof Z, h: string) => { pal[Z[k]] = rgb(h); };
    set("shirt", s.shirt); set("sleeve", s.sleeve ?? s.shirt); set("trousers", s.trousers ?? s.shirt); set("collar", s.collar ?? s.trim); set("arm", "#ffffff"); set("shoe", s.shoe ?? "#ffffff"); set("helmet", s.helmet ?? s.cap ?? s.shirt); set("grille", "#3a3d42"); set("strap", "#23262b"); set("pad", s.pad ?? "#f1f1ee"); set("lining", "#c9cbd0"); set("glove", s.glove ?? "#f3f3f0"); set("palm", "#e2ddd0"); set("band", s.trim); set("kback", s.glove ?? "#f3f3f0"); set("rubber", s.trim); set("kcuff", "#e9e9e6"); set("cap", s.cap ?? s.shirt); set("peak", s.peak ?? s.cap ?? s.shirt); set("capin", "#30343c"); set("hat", "#f2eee2"); set("hatband", s.trim); set("hatin", "#d9d4c6"); set("batf", "#ffffff"); set("batb", "#ffffff"); set("grip", s.grip ?? s.trim);
    const mix = (a: V3, b: V3, k: number): V3 => { k = k < 0 ? 0 : k > 1 ? 1 : k; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }, st = (e: number, v: number, w = 0.004) => Math.min(1, Math.max(0, (v - e) / w + 0.5)), flat = pal.map(pack), cut = s.cut ?? "plain", A = W / 2;
    for (let j = 0; j < H; j++) { const v = 1 - (j + 0.5) / H; for (let i = 0; i < W; i++) { const o = j * W + i, z = this.zones[o]!; let col = flat[z]!; if (cut !== "plain" && z === 1 && i < A) { const u = (i + 0.5) / A, back = v > 0.53, k = back ? 1 - (v - 0.57) / 0.32 : (v - 0.19) / 0.28; /* k: 0 hem, 1 neck */ let m = 0; if (cut === "panels") { const e = Math.abs(u - 0.5); m = st(0.185, e); } else if (cut === "sash") m = back ? 0 : st(-0.055, u - 0.5 + (k - 0.5) * 0.42) * (1 - st(0.055, u - 0.5 + (k - 0.5) * 0.42)); else if (cut === "yoke") m = st(back ? 0.74 : 0.8, k, 0.01); else if (cut === "fade") m = Math.max(0, 0.55 - k) * 1.6; else if (cut === "hoop") m = back ? 0 : st(0.5, k, 0.01) * (1 - st(0.66, k, 0.01)); else if (cut === "split") m = st(0.5, u); if (m > 0) col = pack(mix(shirt, trim, m)); } else if (z === 2 && s.sleeve === undefined && (cut === "panels" || cut === "yoke")) col = pack(mix(sleeve, trim, 0)); d[o] = col; } }
    x.putImageData(im, 0, 0);
    const old = this.paint[side], t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; this.paint[side] = t; this.slots[side]!.uPaint.value = t; old?.dispose(); this.ink[side]!.value.setRGB(...lin(s.ink)); this.cloth[side]!.value.setRGB(...lin(s.shirt)); this.letters(22 + side, [{ s: s.text, cap: 58, y: 157, room: 240 }]); return c;
  }
  /** Name and number on a back. */
  label(cell: number, name: string, number: string) { this.letters(cell, [{ s: name, cap: 43, y: 52, room: 211 }, { s: number, cap: 120, y: 196, room: 181 }]); }
  /** Lines of letters into a cell: the widest cut of the typeface that still fits, a long word a little smaller. */
  private letters(cell: number, rows: { s: string; cap: number; y: number; room: number }[]) {
    const x = this.nctx, cx = (cell % CELLS[0]) * 256, cy = Math.floor(cell / CELLS[0]) * 256; x.save(); x.beginPath(); x.rect(cx, cy, 256, 256); x.clip(); x.fillStyle = "#000"; x.fillRect(cx, cy, 256, 256); x.fillStyle = "#fff"; x.textAlign = "center"; x.textBaseline = "alphabetic";
    for (const r of rows) {
      let size = r.cap / 0.675, w = 0; const cut = (c: string) => { x.font = `820 ${c} ${size}px BVD, "Arial Narrow", Arial, sans-serif`; w = x.measureText(r.s).width || 1; return w <= r.room * 1.06; };
      if (!["semi-condensed", "condensed", "extra-condensed"].some(cut)) { size *= r.room / w; cut("extra-condensed"); }
      x.save(); x.translate(cx + 128, cy + r.y); x.scale(Math.min(1, r.room / w), 1); x.fillText(r.s, 0, 0); x.restore();
    }
    x.restore(); this.names.needsUpdate = true;
  }
  /** Everyone's bones into the texture, everyone into the draw call that suits their size on screen. */
  update(cam: THREE.PerspectiveCamera, height: number, tier: Tier, keep = false, place?: (row: number) => [number, number, number, number]) {
    cam.updateMatrixWorld(); this.frustum.setFromProjectionMatrix(this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); const f = height / (2 * Math.tan((cam.fov * Math.PI) / 360)), e = cam.matrixWorld.elements, cut = tier === "high" ? [300, 105] : tier === "medium" ? [430, 150] : [900, 260]; this.tris = 0;
    for (const k in this.groups) { const g = this.groups[k]!; g.n[0] = g.n[1] = g.n[2] = g.sn = 0; }
    for (const p of this.list) {
      const at = keep ? place!(p.row) : null; if (at ? !at[3] : !p.on) { p.seen = false; continue; } const X = at ? at[0] : p.x, Y = at ? 0 : p.y, Zz = at ? at[2] : p.z, s = p.look.size ?? 1, dx = X - e[12]!, dy = Y + 0.9 - e[13]!, dz = Zz - e[14]!, dist = Math.max(0.3, Math.hypot(dx, dy, dz)); p.px = (1.85 * s * f) / dist; p.lod = p.px > cut[0]! ? 0 : p.px > cut[1]! ? 1 : 2; this.ball.center.set(X, Y + (at ? at[1] : p.body.hip[1]), Zz); this.ball.radius = 1.7; p.seen = this.frustum.intersectsSphere(this.ball);
      if (!keep) p.body.write(this.data, p.row * NB * 12, p.x, p.y, p.z, p.yaw, s); const L = p.look, hide = (L.hat === "sun" || L.hat === "none" || !p.hatOn ? 1 : 0) | (p.bat ? 0 : 2), tone = L.tone ?? [1, 1, 1], arm = HEADS[L.head]!.tone;
      const put = (key: string, t: V3 | number[], cell: number) => { const g = this.groups[key]!, w = (a: Float32Array, b: Float32Array, i: number) => { a[i * 4] = p.row; a[i * 4 + 1] = cell; a[i * 4 + 2] = key.startsWith("sun") ? 0 : hide; b[i * 3] = t[0]!; b[i * 3 + 1] = t[1]!; b[i * 3 + 2] = t[2]!; }; if (p.seen) { /* a light brim shrinks too much: hats stay one step finer than the body */ const d = key.startsWith("sun") ? Math.max(0, p.lod - 1) : p.lod; w(g.who[d]!, g.tone[d]!, g.n[d]!); g.n[d]!++; } w(g.sw, g.st, g.sn++); };
      /* The bare arms take the tone of the face; their picture is a grey of 0.6. */
      const skin = [0, 1, 2].map((i) => (Math.pow(arm[i]! / 255, 2.2) * tone[i]!) / 0.319); if (L.build === "umpire") { put("umpire", tone, -1); if (L.hat !== "none") put("sunhat:u", [1, 1, 1], -1); } else { put(`${L.build}:${L.side}`, skin, L.cell ?? -1); if (L.hat === "sun" && p.hatOn) put(`sunhat:${L.side}`, [1, 1, 1], -1); } put(`head${L.head}`, tone, -1);
    }
    for (const k in this.groups) { const g = this.groups[k]!; for (let l = 0; l < 3; l++) { const n = g.n[l]!; g.mesh[l]!.visible = n > 0; g.geo[l]!.instanceCount = n; if (n) { for (const a of ["aWho", "aTone"]) { const b = g.geo[l]!.attributes[a] as THREE.InstancedBufferAttribute; b.clearUpdateRanges(); b.addUpdateRange(0, n * b.itemSize); b.needsUpdate = true; } this.tris += (n * g.geo[l]!.index!.count) / 3; } } g.shade.visible = g.sn > 0 && tier !== "low"; if (g.sn) { const o = g.shade.geometry as THREE.InstancedBufferGeometry; for (const a of ["aWho", "aTone"]) o.attributes[a]!.needsUpdate = true; } }
    this.tex.needsUpdate = true;
  }
}
export { FAM };
