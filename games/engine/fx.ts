import * as THREE from "three";
import { U, bend } from "./gfx";
import { asset } from "./kit";
import { within } from "./net";
import { TAU, clamp } from "./util";

/** Frames in the particle atlas (4×4). */
export const FX = { soft: 0, disc: 1, smoke: 2, puff: 3, cloud: 4, bolt: 5, star: 6, cross: 7, flare: 8, ring: 9, debris: 10, wisp: 11, burst: 12, streak: 13, twirl: 14, square: 15 } as const;
let atlas: THREE.Texture | null = null;
export async function loadFx() { const plain = () => new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); atlas = (await within(new THREE.TextureLoader().loadAsync(asset("fx.webp")).catch(() => null), 10_000, null)) ?? plain(); atlas.colorSpace = THREE.NoColorSpace; atlas.needsUpdate = true; return atlas; }

export interface Emit { x: number; y: number; z: number; vx?: number; vy?: number; vz?: number; life?: number; size?: number; end?: number; color?: THREE.ColorRepresentation; glow?: number; alpha?: number; add?: number; grav?: number; drag?: number; spin?: number; rot?: number; frame?: number; fadeIn?: number }
const col = new THREE.Color();
/** CPU-simulated billboards in one draw call; `add` blends between smoke (0) and light (1) per particle. */
export class Particles {
  mesh: THREE.Mesh; n = 0; scale = 1; private g = new THREE.InstancedBufferGeometry(); private p: Float32Array; private d: Float32Array; private c: Float32Array; private s: Float32Array;
  constructor(public max = 400) {
    this.p = new Float32Array(max * 4); this.d = new Float32Array(max * 4); this.c = new Float32Array(max * 4); this.s = new Float32Array(max * 12);
    const q = new THREE.PlaneGeometry(1, 1); this.g.index = q.index; this.g.setAttribute("position", q.attributes.position); this.g.setAttribute("uv", q.attributes.uv);
    for (const [k, a] of [["iP", this.p], ["iD", this.d], ["iC", this.c]] as const) { const b = new THREE.InstancedBufferAttribute(a, 4); b.setUsage(THREE.DynamicDrawUsage); this.g.setAttribute(k, b); } this.g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({ defines: { LITE: "" }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { map: { value: atlas }, uCurve: U.curve },
      vertexShader: `attribute vec4 iP,iD,iC; uniform vec2 uCurve; varying vec2 vU; varying vec4 vC; varying float vA; void main(){ vec4 mv=viewMatrix*vec4(iP.xyz,1.); mv.xy+=uCurve*mv.z*mv.z; float c=cos(iD.y),s=sin(iD.y); mv.xy+=mat2(c,s,-s,c)*position.xy*iD.x; gl_Position=projectionMatrix*mv; float f=iD.z; vU=(vec2(mod(f,4.),3.-floor(f/4.))+uv)*.25; vC=iC; vA=iD.w; }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vU; varying vec4 vC; varying float vA; void main(){ float a=texture2D(map,vU).a*vC.a; if(a<.004) discard; gl_FragColor=vec4(vC.rgb*a,a*(1.-vA));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
    this.mesh = new THREE.Mesh(this.g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 950;
  }
  emit(o: Emit) {
    if (this.n >= this.max || (this.scale < 1 && Math.random() > this.scale)) return; const i = this.n++, p = this.p, d = this.d, c = this.c, s = this.s, k = i * 12;
    p[i * 4] = o.x; p[i * 4 + 1] = o.y; p[i * 4 + 2] = o.z; d[i * 4 + 1] = o.rot ?? Math.random() * TAU; d[i * 4 + 2] = o.frame ?? 0; d[i * 4 + 3] = o.add ?? 0; col.set(o.color ?? 0xffffff); const g = o.glow ?? 1; c[i * 4] = col.r * g; c[i * 4 + 1] = col.g * g; c[i * 4 + 2] = col.b * g; c[i * 4 + 3] = 0; d[i * 4] = o.size ?? 1;
    s[k] = o.vx ?? 0; s[k + 1] = o.vy ?? 0; s[k + 2] = o.vz ?? 0; s[k + 3] = 0; s[k + 4] = o.life ?? 1; s[k + 5] = o.size ?? 1; s[k + 6] = o.end ?? (o.size ?? 1); s[k + 7] = o.alpha ?? 1; s[k + 8] = o.grav ?? 0; s[k + 9] = o.drag ?? 0; s[k + 10] = o.spin ?? 0; s[k + 11] = o.fadeIn ?? 0.08;
  }
  /** `count` particles spraying out from a point. */
  burst(count: number, o: Emit & { speed?: number; spread?: number; up?: number }) { const sp = o.speed ?? 4, up = o.up ?? 0; for (let i = 0; i < count; i++) { const a = Math.random() * TAU, z = Math.random() * 2 - 1, r = Math.sqrt(1 - z * z), v = sp * (0.35 + Math.random() * 0.65); this.emit({ ...o, vx: (o.vx ?? 0) + Math.cos(a) * r * v, vy: (o.vy ?? 0) + z * v + up, vz: (o.vz ?? 0) + Math.sin(a) * r * v, life: (o.life ?? 0.7) * (0.6 + Math.random() * 0.6), size: (o.size ?? 0.3) * (0.6 + Math.random() * 0.8), end: o.end === undefined ? undefined : o.end * (0.7 + Math.random() * 0.6), x: o.x + (Math.random() - 0.5) * (o.spread ?? 0), y: o.y + (Math.random() - 0.5) * (o.spread ?? 0), z: o.z + (Math.random() - 0.5) * (o.spread ?? 0) }); } }
  update(dt: number) {
    const p = this.p, d = this.d, c = this.c, s = this.s;
    for (let i = 0; i < this.n; i++) {
      let k = i * 12; s[k + 3]! += dt; const t = s[k + 3]! / s[k + 4]!;
      if (t >= 1) { const l = --this.n; if (l !== i) { p.copyWithin(i * 4, l * 4, l * 4 + 4); d.copyWithin(i * 4, l * 4, l * 4 + 4); c.copyWithin(i * 4, l * 4, l * 4 + 4); s.copyWithin(k, l * 12, l * 12 + 12); i--; } continue; }
      const f = Math.exp(-s[k + 9]! * dt); s[k]! *= f; s[k + 1] = s[k + 1]! * f - s[k + 8]! * dt; s[k + 2]! *= f; p[i * 4]! += s[k]! * dt; p[i * 4 + 1]! += s[k + 1]! * dt; p[i * 4 + 2]! += s[k + 2]! * dt; d[i * 4 + 1]! += s[k + 10]! * dt; d[i * 4] = s[k + 5]! + (s[k + 6]! - s[k + 5]!) * t; const fi = s[k + 11]!; c[i * 4 + 3] = s[k + 7]! * (t < fi ? t / fi : 1 - Math.pow((t - fi) / (1 - fi), 1.6));
    }
    this.g.instanceCount = this.n; if (this.n) for (const k of ["iP", "iD", "iC"]) { const a = this.g.attributes[k] as THREE.InstancedBufferAttribute; a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4); a.needsUpdate = true; }
  }
  clear() { this.n = 0; this.g.instanceCount = 0; }
}

/** Snow, rain, dust or petals around the camera. Moves entirely on the GPU, so it costs no script time. */
export class Weather {
  points: THREE.Points; private m: THREE.ShaderMaterial; private count: number;
  constructor(o: { count: number; box?: [number, number, number]; fall?: number; wind?: [number, number]; size?: number; color?: string; alpha?: number; flutter?: number; streak?: number }) {
    this.count = o.count; const g = new THREE.BufferGeometry(), a = new Float32Array(o.count * 3), r = new Float32Array(o.count); for (let i = 0; i < o.count; i++) { a[i * 3] = Math.random(); a[i * 3 + 1] = Math.random(); a[i * 3 + 2] = Math.random(); r[i] = Math.random(); } g.setAttribute("position", new THREE.BufferAttribute(a, 3)); g.setAttribute("r", new THREE.BufferAttribute(r, 1)); const b = o.box ?? [36, 22, 36];
    this.m = new THREE.ShaderMaterial({ defines: { LITE: "" }, transparent: true, depthWrite: false, uniforms: { uTime: U.time, box: { value: new THREE.Vector3(...b) }, fall: { value: o.fall ?? 2.4 }, wind: { value: new THREE.Vector2(...(o.wind ?? [0.6, 0])) }, size: { value: o.size ?? 0.09 }, col: { value: new THREE.Color(o.color ?? "#ffffff") }, alpha: { value: o.alpha ?? 0.85 }, flut: { value: o.flutter ?? 0.5 }, h: { value: 800 }, streak: { value: o.streak ?? 0 }, shift: { value: new THREE.Vector3() } },
      vertexShader: `attribute float r; uniform float uTime,fall,size,flut,h; uniform vec3 box,shift; uniform vec2 wind; varying float vA; void main(){ vec3 p=position*box; p.y-=uTime*fall*(.6+r*.8); p.xz+=wind*uTime*(.6+r*.8); p.x+=sin(uTime*(.8+r)+r*40.)*flut; p.z+=cos(uTime*(.7+r)+r*17.)*flut; p-=shift; vec3 q=mod(p-cameraPosition+box*.5,box)-box*.5; vec4 mv=viewMatrix*vec4(cameraPosition+q,1.); gl_Position=projectionMatrix*mv; float d=-mv.z; gl_PointSize=clamp(size*(.5+r)*h*projectionMatrix[1][1]/max(d,.4),1.,42.); vA=smoothstep(.4,2.,d)*smoothstep(box.z*.5,box.z*.3,d); }`,
      fragmentShader: `uniform vec3 col; uniform float alpha,streak; varying float vA; void main(){ vec2 c=gl_PointCoord-.5; c.x*=1.+streak*7.; float a=smoothstep(.5,.08,length(c))*alpha*vA; if(a<.01) discard; gl_FragColor=vec4(col,a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
    this.points = new THREE.Points(g, this.m); this.points.frustumCulled = false; this.points.renderOrder = 960; this.points.onBeforeRender = (r2) => { this.m.uniforms.h!.value = r2.getDrawingBufferSize(new THREE.Vector2()).y * 0.5; };
  }
  density(k: number) { this.points.geometry.setDrawRange(0, Math.floor(this.count * k)); }
  set(k: string, v: any) { (this.m.uniforms as any)[k].value = v; }
  /** Scrolls the field when the world moves but the camera doesn't. */
  scroll(dx: number, dy: number, dz: number) { this.m.uniforms.shift!.value.x += dx; this.m.uniforms.shift!.value.y += dy; this.m.uniforms.shift!.value.z += dz; }
}

/** A ribbon that follows a moving point: slashes, drift marks, comet tails. */
export class Ribbon {
  mesh: THREE.Mesh; private pos: Float32Array; private alpha: Float32Array; private pts: { x: number; y: number; z: number; w: number; nx: number; ny: number; nz: number; t: number }[] = [];
  constructor(private max: number, color: THREE.ColorRepresentation, private life = 0.4, private o: { additive?: boolean; opacity?: number; glow?: number; /** Pointed at both ends, like the flash of a blade. */ taper?: boolean } = {}) {
    const g = new THREE.BufferGeometry(); this.pos = new Float32Array(max * 6); this.alpha = new Float32Array(max * 8); g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3)); g.setAttribute("color", new THREE.BufferAttribute(this.alpha, 4)); const ix: number[] = []; for (let i = 0; i < max - 1; i++) { const a = i * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } g.setIndex(ix); g.setDrawRange(0, 0);
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(o.glow ?? 1), vertexColors: true, transparent: true, opacity: o.opacity ?? 1, depthWrite: false, side: THREE.DoubleSide, blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending }); bend(m); this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 940;
  }
  /** (nx,ny,nz) is the ribbon's width direction. */
  add(x: number, y: number, z: number, w: number, nx: number, ny: number, nz: number) { this.pts.push({ x, y, z, w, nx, ny, nz, t: 0 }); if (this.pts.length > this.max) this.pts.shift(); }
  shift(dx: number, dy: number, dz: number) { for (const p of this.pts) { p.x += dx; p.y += dy; p.z += dz; } }
  update(dt: number) {
    for (const p of this.pts) p.t += dt; while (this.pts.length && this.pts[0]!.t > this.life) this.pts.shift(); const n = this.pts.length;
    for (let i = 0; i < n; i++) { const p = this.pts[i]!, k = i * 6, a = clamp(1 - p.t / this.life), w = this.o.taper ? p.w * Math.pow(a, 0.75) * Math.min(1, (n - 1 - i) / 3) : p.w; this.pos[k] = p.x - p.nx * w; this.pos[k + 1] = p.y - p.ny * w; this.pos[k + 2] = p.z - p.nz * w; this.pos[k + 3] = p.x + p.nx * w; this.pos[k + 4] = p.y + p.ny * w; this.pos[k + 5] = p.z + p.nz * w; for (let s = 0; s < 2; s++) { const c = i * 8 + s * 4; this.alpha[c] = this.alpha[c + 1] = this.alpha[c + 2] = 1; this.alpha[c + 3] = p.w <= 0 ? 0 : a; } }
    const g = this.mesh.geometry; g.setDrawRange(0, Math.max(0, n - 1) * 6); g.attributes.position!.needsUpdate = true; g.attributes.color!.needsUpdate = true;
  }
  clear() { this.pts.length = 0; this.mesh.geometry.setDrawRange(0, 0); }
}

let blobTex: THREE.Texture | null = null;
/** Soft contact shadow under a character or prop. Grounds things on Low, where real shadows are off. */
export function blob(size = 1, alpha = 0.42) {
  if (!blobTex) { const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d")!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(0.45, "rgba(0,0,0,.62)"); g.addColorStop(1, "rgba(0,0,0,0)"); x.fillStyle = g; x.fillRect(0, 0, 64, 64); blobTex = new THREE.CanvasTexture(c); }
  const m = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity: alpha, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); bend(m); const p = new THREE.Mesh(new THREE.PlaneGeometry(size, size), m); p.rotation.x = -Math.PI / 2; p.renderOrder = 5; return p;
}

/** Flames that lick and flicker, always turned to the camera. One draw call for all fires. */
export function makeFlames(n: number) {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, defines: { LITE: "" }, uniforms: { t: U.time, n: U.noise, uCurve: U.curve },
    vertexShader: "uniform float t; uniform vec2 uCurve; varying vec2 v; varying float s; void main(){ v=uv; vec3 o=instanceMatrix[3].xyz; s=fract(o.x*.37+o.z*.71); vec4 p=modelViewMatrix*vec4(o,1.); vec2 k=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz)); p.xy+=vec2(position.x,position.y+.5)*k+uCurve*p.z*p.z; gl_Position=projectionMatrix*p; }",
    fragmentShader: `varying vec2 v; varying float s; uniform float t; uniform sampler2D n;
void main(){ vec2 p=vec2((v.x-.5)*2.,v.y); float a=texture2D(n,vec2(p.x*.16+s*7.,p.y*.3-t*.55)).r-.5, b=texture2D(n,vec2(p.x*.42-s*3.,p.y*.62-t*1.05)).g-.5; p.x+=(a*1.5+b*.7)*p.y; float w=.66*pow(max(1.-p.y,0.),.72)*smoothstep(-.05,.2,p.y)+.001, d=abs(p.x)/w;
float body=smoothstep(1.,.45,d)*smoothstep(1.,.7,p.y+b*.3), core=smoothstep(.8,.05,d)*smoothstep(.72,.05,p.y);
vec3 c=mix(vec3(1.,.2,.03),vec3(1.,.55,.1),body); c=mix(c,vec3(1.,.9,.55),core); float halo=exp(-dot(vec2((v.x-.5)*2.6,(v.y-.34)*2.2),vec2((v.x-.5)*2.6,(v.y-.34)*2.2))*2.6)*.16;
gl_FragColor=vec4(c*body*(1.1+core*1.5)+vec3(1.,.45,.12)*halo,body*.7);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  const f = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), m, n); f.frustumCulled = false; f.renderOrder = 60; f.count = 0; return f;
}

/** Sunbeams: tall soft sheets that shimmer slowly and fade where the camera touches them. Instances stand on their foot, y up. */
export function beamMat(color: string, power = 0.5) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, defines: { LITE: "" }, uniforms: { t: U.time, n: U.noise, uCurve: U.curve, c: { value: new THREE.Color(color) }, k: { value: power } },
    vertexShader: "uniform vec2 uCurve; varying vec2 v; varying float d, s; void main(){ v=uv; vec4 p=vec4(position,1.); s=0.;\n#ifdef USE_INSTANCING\np=instanceMatrix*p; s=fract(instanceMatrix[3].x*.13+instanceMatrix[3].z*.17);\n#endif\np=modelViewMatrix*p; d=-p.z; p.xy+=uCurve*p.z*p.z; gl_Position=projectionMatrix*p; }",
    fragmentShader: `varying vec2 v; varying float d, s; uniform float t, k; uniform sampler2D n; uniform vec3 c;
void main(){ float e=smoothstep(0.,.3,v.x)*smoothstep(1.,.7,v.x)*smoothstep(.04,.46,v.y)*smoothstep(1.,.8,v.y); float a=texture2D(n,vec2(v.x*.55+s*5.+t*.006,s*3.+t*.004)).a; a=.3+.95*smoothstep(.35,.95,a); gl_FragColor=vec4(c*k*e*a*smoothstep(1.5,7.,d)*smoothstep(95.,45.,d),1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
#ifdef TONE_MAPPING
gl_FragColor.rgb*=.3; /* no effects chain: the light is added to finished colours, where it counts for far more */
#endif
}`,
  });
}
