import * as THREE from "three";
import { U, both, uber, type Gfx } from "../../engine/gfx";
import { asset } from "../../engine/kit";
import { CREASE, STUMPS } from "./ball";
import type { Venue } from "./venues";
/* Everything that lies or stands on the grass: the mown field, the square, the pitch with its creases and wear, stumps, rope, boards, sight-screens. */
const G2 = (v: number) => v.toFixed(4), col = (c: string) => { const k = new THREE.Color(c); return `vec3(${G2(k.r)},${G2(k.g)},${G2(k.b)})`; };
const grey = () => { const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); t.needsUpdate = true; return t as THREE.Texture; }, TILE = { uTurf: { value: grey() }, uSoil: { value: grey() } };
/** The close-up pictures of turf and pitch; the field is drawn without them until they are here. */
export async function tiles() { const get = async (f: string, u: { value: THREE.Texture }) => { const t = await new THREE.TextureLoader().loadAsync(asset(`cricket/${f}`)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; u.value = t; }; await Promise.all([get("turf.webp", TILE.uTurf), get("soil.webp", TILE.uSoil)]); }
/** Values the light of the ground needs everywhere: the shadow of the stands, the water on everything, the floodlights. */
export const L = { /** Rim of the stands: half-axes, height, softness. */ uRing: { value: new THREE.Vector4(80, 80, 20, 6) }, uWet: { value: 0 }, uLamps: { value: 0 }, uLean: { value: 0 } };
/** 1 in the sun, 0 where the stands or their roof throw their shadow. */
export const SHADE = /* glsl */ `
uniform vec4 uRing; float openSky(vec3 p, vec3 s){ vec2 d=s.xz; float q=length(d); if(q<.02) return 1.; d/=q; vec2 e=uRing.xy; vec2 a=p.xz/e, b=d/e; float A=dot(b,b), B=dot(a,b), C=dot(a,a)-1.; float D=B*B-A*C; if(D<0.||C>0.) return 1.; float t=(-B+sqrt(D))/A; float h=p.y+t*s.y/q; float w=uRing.w*(.6+t*.016); return smoothstep(uRing.z-w,uRing.z+w,h); }`;

export class Ground {
  root = new THREE.Group(); private field: THREE.Mesh; private mat: THREE.Material; stumps: Wicket[] = []; private boards!: THREE.Mesh; private bm!: THREE.ShaderMaterial; private worn = { value: 0 }; screens: THREE.Mesh[] = [];
  constructor(private gfx: Gfx, public v: Venue) {
    const [a, b] = v.rope;
    this.mat = uber({ rough: 0.96, env: 0.35 }); both(this.mat, (m) => this.paint(m));
    /* finer in the middle, so the near ground bends light by its own normals */
    const g = new THREE.CircleGeometry(1, 96, 0, Math.PI * 2).rotateX(-Math.PI / 2), p = g.attributes.position!; for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (a + 26), 0, p.getZ(i) * (b + 26)); this.field = new THREE.Mesh(g, this.mat); this.field.receiveShadow = true; this.field.frustumCulled = false; this.root.add(this.field);
    this.rope(a, b); this.makeBoards(a, b); this.makeScreens(b); for (const e of [1, -1]) { const w = new Wicket(); w.root.position.z = e * STUMPS; w.root.rotation.y = e > 0 ? 0 : Math.PI; this.stumps.push(w); this.root.add(w.root); }
  }
  /** Overs played: footmarks and a worn length. */
  wear(k: number) { this.worn.value = k; }
  private paint(m: THREE.Material) {
    const v = this.v, old = m.onBeforeCompile, soil = new THREE.Color(v.soil).lerp(new THREE.Color("#b9ab86"), 0.45), light = soil.clone().lerp(new THREE.Color("#e6dcc2"), 0.5), [a, b] = v.rope;
    m.onBeforeCompile = (s, r) => {
      old?.call(m, s, r); Object.assign(s.uniforms, L, TILE, { uWorn: this.worn });
      s.fragmentShader = `uniform float uWet,uWorn,uLamps; uniform sampler2D uTurf,uSoil; ${SHADE}\nfloat wetK;\n` + s.fragmentShader.replace("#include <map_fragment>", /* glsl */ `
vec2 q=vWPos.xz; float px=max(fwidth(q.x),fwidth(q.y)); vec3 vd=normalize(cameraPosition-vWPos); float far=length(cameraPosition-vWPos);
vec4 n1=texture2D(uNoise,q*.021), n2=texture2D(uNoise,q*.33), n3=texture2D(uNoise,q*1.9+.37); vec4 n0=texture2D(uNoise,q*.0065+.2);
/* mown bands: the blades lie away or towards you, so the light bands change sides with your view */
float bw=${v.mow === "stripes" ? "5.6" : v.mow === "checks" ? "7.5" : "6.4"}; vec2 lay=vec2(0.,1.); float w1; ${v.mow === "rings" ? "float rr=length(q*vec2(1.," + G2(a / b) + ")); w1=rr/bw; lay=normalize(q+vec2(.001));" : "w1=q.x/bw+.5;"} float e1=clamp(px/bw*1.6,.012,.5); float s1=abs(fract(w1*.5)*2.-1.); float band=smoothstep(.5-e1,.5+e1,s1)*2.-1.; vec2 sq=abs(q)-vec2(12.6,13.6); float sd=max(sq.x,sq.y)+(texture2D(uNoise,q*.33).r-.5)*.7; float inSq=1.-smoothstep(-.35,.35,sd); band*=1.-inSq*.85;
${v.mow === "checks" ? "float w2=q.y/bw+.5, s2=abs(fract(w2*.5)*2.-1.); float b2=smoothstep(.5-e1,.5+e1,s2)*2.-1.; band=band*.62+b2*.5;" : ""}
float toward=dot(normalize(vd.xz+1e-4),lay); band*=clamp(toward*1.7,-1.,1.)*smoothstep(600.,60.,far); band*=smoothstep(0.,6.,${G2(Math.min(a, b))}-length(q)*.98+4.);
vec3 gr=mix(${col(v.grass[0])},${col(v.grass[1])},.5+band*.42+(n1.r-.5)*.5+(n0.g-.5)*.35); vec3 t1=texture2D(uTurf,q*.62).rgb*2., t2=texture2D(uTurf,mat2(.80,.60,-.60,.80)*q*.171).rgb*2.; gr*=.64+.22*(n2.g-.5)*smoothstep(90.,8.,far); gr*=mix(vec3(1.),t1,.92*smoothstep(34.,5.,far))*mix(vec3(1.),t2,.45*smoothstep(110.,14.,far)); gr=mix(vec3(dot(gr,vec3(.3,.59,.11))),gr,.86); gr=mix(gr,gr*vec3(1.16,1.06,.70),smoothstep(.55,.85,n1.b)*.30);
/* the square: shorter, paler, with the strips of other matches */
float strip=fract(q.x/3.05+.5); float used=texture2D(uNoise,vec2(floor(q.x/3.05+.5)*.173,.31)).r; vec3 straw=mix(${col(v.soil)},vec3(.42,.37,.20),.6); vec3 sg=mix(gr*1.04+vec3(.016,.012,.003),straw*.80,smoothstep(.36,.74,used)*.42*step(1.6,abs(q.x))+.06); sg*=1.-.10*smoothstep(.06,.0,min(strip,1.-strip)); gr=mix(gr,sg,inSq);
/* the pitch: rolled soil, dead grass, cracks, the marks of boots */
vec2 pc=abs(q)-vec2(1.525,11.3); float pd=max(pc.x,pc.y)+(n2.g-.5)*.10; float pit=1.-smoothstep(-.05,.05,pd); vec4 p1=texture2D(uNoise,q*vec2(.9,.16)), p2=texture2D(uNoise,q*vec2(3.7,2.3)+.11); vec3 so=mix(vec3(${G2(soil.r)},${G2(soil.g)},${G2(soil.b)}),vec3(${G2(light.r)},${G2(light.g)},${G2(light.b)}),clamp(.45+(p1.r-.5)*1.1+(p2.g-.5)*.5,0.,1.)); vec3 so1=texture2D(uSoil,q*.60).rgb*2., so2=texture2D(uSoil,q.yx*.23+.4).rgb*2.; so*=mix(vec3(1.),so1,.80*smoothstep(38.,6.,far))*mix(vec3(1.),so2,.45*smoothstep(80.,10.,far))*.97;
so=mix(so,so*vec3(.72,.86,.50),${G2(0.18 + v.pitch.seam * 0.5)}*smoothstep(.35,.75,p1.g+.15*p2.r)); float cr=texture2D(uNoise,q*vec2(.55,.75)+.6).a, cl=1.-smoothstep(.0,.020+px*.5,abs(cr-.5)); so*=1.-cl*${G2(v.crack * 0.55)}*smoothstep(24.,4.,far)*smoothstep(1.5,1.1,abs(q.x));
float za=abs(q.y); float good=exp(-pow((za-3.9)/1.5,2.))*smoothstep(.75,.2,abs(q.x)); so=mix(so,so*vec3(1.10,1.04,.92)+.018,good*(.35+.4*uWorn)); vec2 fm=vec2(abs(q.x)-.62,za-7.35); float foot=exp(-dot(fm*vec2(2.7,1.25),fm*vec2(2.7,1.25)))*step(.2,1.); vec2 f2=vec2(abs(q.x)-.42,za-8.65); foot+=exp(-dot(f2*vec2(2.4,2.6),f2*vec2(2.4,2.6))); so=mix(so,so*vec3(.72,.66,.60)*(.82+.5*p2.g),clamp(foot*(.25+.65*uWorn),0.,.85)); vec2 st=vec2(q.x*1.6,za-8.95); so*=1.-.16*(.4+.6*uWorn)*exp(-dot(st*2.2,st*2.2))*p2.r*1.6;
vec3 c=mix(gr,so,pit);
/* chalk: bowling crease, popping crease, return creases, the wide lines, the ring */
float zz=za, xx=abs(q.x), lw=.025, aa=max(px*.7,.004), ln=0.;
#define SEG(d,h) (1.-smoothstep(h-aa*.5,h+aa,abs(d)))
ln=max(ln,SEG(zz-${G2(STUMPS)},lw)*(1.-smoothstep(1.32,1.34,xx))); ln=max(ln,SEG(zz-${G2(CREASE)},lw)*(1.-smoothstep(1.83,1.86,xx))); ln=max(ln,SEG(xx-1.32,lw)*smoothstep(${G2(CREASE - 0.02)},${G2(CREASE)},zz)*(1.-smoothstep(11.28,11.30,zz))); ln=max(ln,SEG(xx-.89,.018)*smoothstep(${G2(CREASE - 0.02)},${G2(CREASE)},zz)*(1.-smoothstep(${G2(STUMPS)},${G2(STUMPS + 0.02)},zz)));
ln*=(.80+.35*n3.r)*(1.-uWorn*.35*p2.b); c=mix(c,vec3(.93,.94,.92),clamp(ln,0.,1.)*.92);
{ vec2 r=vec2(q.x,abs(q.y)-${G2(STUMPS)}); float rd=abs(q.y)<${G2(STUMPS)}?abs(xx-27.43):abs(length(r)-27.43); float an=abs(q.y)<${G2(STUMPS)}?q.y/4.57:atan(r.y,q.x)*27.43/4.57; float dash=abs(fract(an)-.5)*4.57; c=mix(c,vec3(.93),(1.-smoothstep(.09,.09+px,rd))*(1.-smoothstep(.11,.11+px,dash))*.9); }
wetK=uWet*(.75+.5*n1.g); c*=1.-.34*wetK; diffuseColor.rgb=c;`)
        .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,mix(.42,.18,pit),clamp(wetK,0.,1.));`)
        /* the shadow of the stands takes the sun away, not the sky */
        .replace("#include <lights_fragment_begin>", `float sky_=openSky(vWPos,uSunDir);\n#include <lights_fragment_begin>\nreflectedLight.directDiffuse*=mix(sky_,1.,uLamps); reflectedLight.directSpecular*=mix(sky_,1.,uLamps);`);
      if (/* Low has no roughness */ (m as any).isMeshLambertMaterial) s.fragmentShader = s.fragmentShader.replace(/reflectedLight\.directSpecular\*=mix\(sky_,1\.,uLamps\);/, "");
    };
    const key = m.customProgramCacheKey?.bind(m); m.customProgramCacheKey = () => `field-${v.id}${key ? key() : ""}`;
  }
  /** The padded rope with its triangles. */
  private rope(a: number, b: number) {
    const N = 220, P: number[] = [], C: number[] = [], I: number[] = [], c1 = new THREE.Color("#f4f5f3"), c2 = new THREE.Color("#1f63c9"), c3 = new THREE.Color("#e8a11c"); for (let i = 0; i < N; i++) { const t0 = (i / N) * Math.PI * 2, t1 = ((i + 0.985) / N) * Math.PI * 2, c = i % 6 === 2 ? c2 : i % 6 === 5 ? c3 : c1, at = (t: number, o: number, y: number) => P.push(Math.sin(t) * (a + o), y, -Math.cos(t) * (b + o)), n = P.length / 3; for (const t of [t0, t1]) { at(t, 0, 0.01); at(t, 0.36, 0.34); at(t, 0.62, 0.01); } for (let q = 0; q < 6; q++) C.push(c.r, c.g, c.b); I.push(n, n + 3, n + 1, n + 1, n + 3, n + 4, n + 1, n + 4, n + 2, n + 2, n + 4, n + 5); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals(); const m = new THREE.Mesh(g, uber({ vertexColors: true, rough: 0.6, side: THREE.DoubleSide })); m.receiveShadow = true; m.frustumCulled = false; this.root.add(m);
  }
  /** Lit advertising boards round the field: our own games; big words when something happens. */
  private makeBoards(a: number, b: number) {
    const c = document.createElement("canvas"); c.width = 2048; c.height = 512; const x = c.getContext("2d")!, ads: [string, string, string][] = [["BLIZZARDVERSE", "#0b1c3f", "#7fd4ff"], ["PLAY FREE", "#ffd23a", "#141414"], ["SIXER SMASH", "#0a6b3c", "#ffffff"], ["NO DOWNLOAD", "#f4f6f8", "#c81f36"], ["LAST LIGHT", "#1b1430", "#ff9d5c"], ["35 GAMES", "#c81f36", "#ffffff"], ["NOVA STRIKE", "#05233a", "#5ff0ff"], ["JUST PLAY", "#ffffff", "#0b1c3f"]];
    const word = (s: string, cx: number, y: number, h: number, w: number, f: string) => { x.fillStyle = f; x.textAlign = "center"; x.textBaseline = "middle"; let z = h * 0.74; x.font = `900 ${z}px BVT, "Archivo", Impact, "Arial Black", sans-serif`; const t = x.measureText(s).width; if (t > w * 0.9) { z *= (w * 0.9) / t; x.font = `900 ${z}px BVT, "Archivo", Impact, "Arial Black", sans-serif`; } x.fillText(s, cx, y + h * 0.53); };
    ads.forEach(([s, bg, fg], i) => { x.fillStyle = bg; x.fillRect(i * 256, 0, 256, 128); word(s, i * 256 + 128, 0, 128, 256, fg); }); const row = (r: number, s: string, bg: string, fg: string, bg2: string) => { for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? bg : bg2; x.fillRect(i * 256, r * 128, 256, 128); word(s, i * 256 + 128, r * 128, 128, 256, i % 2 ? fg : "#ffffff"); } }; row(1, "FOUR", "#1360d8", "#ffe14d", "#0b3f98"); row(2, "SIX", "#ffc61a", "#1a1430", "#e2361f"); row(3, "WICKET", "#d3172e", "#ffffff", "#14161c");
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8;
    const N = 144, P: number[] = [], UV: number[] = [], I: number[] = []; let s = 0, px = 0, pz = 0; for (let i = 0; i <= N; i++) { const th = (i / N) * Math.PI * 2, X = Math.sin(th) * (a + 4.2), Z = -Math.cos(th) * (b + 4.2); if (i) s += Math.hypot(X - px, Z - pz); px = X; pz = Z; P.push(X, 0, Z, X * 1.0012, 0.92, Z * 1.0012); UV.push(s, 0, s, 1); if (i < N) { const n = i * 2; I.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); } }
    const rep = Math.round(s / 44); for (let i = 0; i < UV.length; i += 2) UV[i] = (UV[i]! / s) * rep; const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(UV, 2)); g.setIndex(I);
    this.bm = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { map: { value: t }, uT: U.time, uRow: { value: 0 }, uK: { value: 1 } }, vertexShader: "varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: /* glsl */ `uniform sampler2D map; uniform float uT,uRow,uK; varying vec2 vU; void main(){ float u=uRow<.5?vU.x+floor(uT/9.)*.125+smoothstep(0.,.9,mod(uT,9.))*.125-.125:vU.x+uT*.10; vec2 w=vec2(u,1.-(uRow+1.-clamp(vU.y,.02,.98))*.25); vec3 c=texture2D(map,w).rgb; float led=.93+.07*step(.25,fract(vU.y*24.)); if(uRow>.5) c*=.8+.45*step(.5,fract(uT*3.)); if(gl_FrontFacing) c=vec3(.05); gl_FragColor=vec4(c*uK*led,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` }); this.boards = new THREE.Mesh(g, this.bm); this.boards.frustumCulled = false; this.root.add(this.boards);
    /* their backs and feet */
    const back = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.95, 72, 1, true), uber({ color: 0x20242b, rough: 0.8, side: THREE.DoubleSide })); back.scale.set(a + 4.5, 1, b + 4.5); back.position.y = 0.45; this.root.add(back);
  }
  /** 0 the usual, 1 four, 2 six, 3 wicket. `k`: how bright they burn. */
  board(row: number) { this.bm.uniforms.uRow!.value = row; } bright(k: number) { this.bm.uniforms.uK!.value = k; }
  private makeScreens(b: number) { const m = uber({ color: 0x0d0f12, rough: 0.95, env: 0.2 }), f = uber({ color: 0x2b2f36, rough: 0.7 }); for (const e of [-1, 1]) { const s = new THREE.Mesh(new THREE.BoxGeometry(15, 6.2, 0.18), m), z = e * (b + 6.2); s.position.set(0, 4.0, z); s.userData.end = e; this.screens.push(s); const legs = new THREE.Mesh(new THREE.BoxGeometry(15.3, 0.25, 0.5), f); legs.position.set(0, 0.85, z + e * 0.12); this.root.add(s, legs); } }
  dispose() { this.root.traverse((o: any) => { o.geometry?.dispose?.(); }); this.mat.dispose(); (this.mat.userData.lo as THREE.Material | undefined)?.dispose(); void this.gfx; }
}

/* ------------------------------------------------ three stumps and two bails ------------------------------------------------ */
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), D1 = V(0, 0, 0), Q1 = new THREE.Quaternion();
interface Rod { m: THREE.Mesh; home: THREE.Vector3; bail: boolean; /** Long axis in its own space. */ ax: THREE.Vector3; /** Both ends and their speeds. */ a: THREE.Vector3; b: THREE.Vector3; va: THREE.Vector3; vb: THREE.Vector3; free: boolean; spin: number; turn: number; lean: number; to: number; lv: number; dir: THREE.Vector3 }
export class Wicket {
  root = new THREE.Group(); private parts: Rod[] = []; private t = -1; private lamp: THREE.MeshStandardMaterial[] = []; private glow = 0;
  constructor() {
    /* A stump: turned ash with a point; the cap and the bails light up when they part, as on television. */
    const prof = [[0, 0], [0.0175, 0.0], [0.0175, 0.655], [0.0150, 0.662], [0.0150, 0.668], [0.0178, 0.676], [0.0178, 0.700], [0.013, 0.711], [0, 0.711]].map(([x, y]) => new THREE.Vector2(x, y)), wood = uber({ color: 0xe8c178, rough: 0.42 }), cap = () => { const m = uber({ color: 0xe9e9ee, rough: 0.35, emissive: 0xff1c10, emissiveIntensity: 0 }); this.lamp.push(m as THREE.MeshStandardMaterial); return m; }, g = new THREE.LatheGeometry(prof, 14), brand = new THREE.CylinderGeometry(0.0182, 0.0182, 0.22, 14, 1, true).translate(0, 0.50, 0), bm = uber({ color: 0x123d8c, rough: 0.5 }), top = new THREE.CylinderGeometry(0.0184, 0.0184, 0.026, 14).translate(0, 0.690, 0);
    for (const x of [-0.0968, 0, 0.0968]) { const m = new THREE.Mesh(g, wood); m.add(new THREE.Mesh(brand, bm), new THREE.Mesh(top, cap())); m.children.forEach((c) => (c.castShadow = false)); m.castShadow = true; this.add(m, V(x, 0, 0), false); }
    const bail = new THREE.LatheGeometry([[0, -0.054], [0.006, -0.054], [0.0065, -0.040], [0.0105, -0.034], [0.0085, 0], [0.0105, 0.034], [0.0065, 0.040], [0.006, 0.054], [0, 0.054]].map(([x, y]) => new THREE.Vector2(x, y)), 10).rotateZ(Math.PI / 2); for (const x of [-0.0484, 0.0484]) { const m = new THREE.Mesh(bail, cap()); m.castShadow = true; this.add(m, V(x, 0.716, 0), true); }
  }
  private add(m: THREE.Mesh, home: THREE.Vector3, bail: boolean) { m.position.copy(home); const ax = bail ? V(1, 0, 0) : V(0, 1, 0), a = bail ? V(home.x - 0.054, home.y, home.z) : home.clone(), b = bail ? V(home.x + 0.054, home.y, home.z) : V(home.x, 0.711, home.z); this.parts.push({ m, home, bail, ax, a, b, va: V(0, 0, 0), vb: V(0, 0, 0), free: false, spin: 0, turn: 0, lean: 0, to: 0, lv: 0, dir: V(0, 0, 1) }); this.root.add(m); }
  /** Knocked by something coming along +z (own space: +z is behind the wicket); without much force only the bails go. */
  smash(r: () => number, force = 1, x = 0) {
    if (this.t >= 0) return; this.t = 0; this.glow = 1; const q = () => r() - 0.5;
    for (const p of this.parts) { if (p.bail) { const vx = q() * 2.2 + Math.sign(p.home.x) * 0.5, vy = 2.2 + r() * 1.8 + force * 1.5, vz = 0.7 + force * 3.0 * (0.5 + r()); p.va.set(vx + q(), vy + q() * 3, vz + q() * 3); p.vb.set(vx + q(), vy + q() * 3, vz + q() * 3); p.free = true; p.turn = q() * 40; continue; } const near = Math.max(0, 1 - Math.abs(p.home.x - x) / 0.15) * force; if (near > 0.6) { const s = q() * 1.4, k = Math.min(1.25, near); p.vb.set(s, (0.4 + r()) * k, (4.2 + r() * 2.2) * k); p.va.set(s * 0.6, (2.6 + r() * 1.6) * k, (1.5 + r() * 1.2) * k); p.free = true; p.turn = q() * 6; } else if (near > 0.05) { p.to = 0.14 + near * (0.5 + r() * 0.5); p.dir.set(Math.sign(p.home.x - x || q()) * (0.25 + r() * 0.5), 0, 1).normalize(); } }
  }
  get broken() { return this.t >= 0; }
reset() { this.t = -1; this.glow = 0; for (const p of this.parts) { p.free = false; p.lean = p.to = p.lv = p.spin = p.turn = 0; if (p.bail) { p.a.set(p.home.x - 0.054, p.home.y, p.home.z); p.b.set(p.home.x + 0.054, p.home.y, p.home.z); } else { p.a.copy(p.home); p.b.set(p.home.x, 0.711, p.home.z); } p.va.set(0, 0, 0); p.vb.set(0, 0, 0); this.show(p); } this.light(); }
  private show(p: Rod) { const d = D1.subVectors(p.b, p.a).normalize(); p.m.quaternion.setFromUnitVectors(p.ax, d).multiply(Q1.setFromAxisAngle(p.ax, p.spin)); if (p.bail) p.m.position.addVectors(p.a, p.b).multiplyScalar(0.5); else p.m.position.copy(p.a); }
  private light() { const on = this.glow > 0 ? (Math.floor((this.t < 0 ? 0 : this.t) * 9) % 2 && this.t < 1.2 ? 0.25 : 1) * this.glow : 0; for (const m of this.lamp) both(m, (q) => { q.emissiveIntensity = on * 3.2; }); }
step(dt: number) {
    if (this.t < 0) return; this.t += dt; if (this.t > 3.4) this.glow = Math.max(0, this.glow - dt * 1.2); this.light(); const n = Math.max(1, Math.ceil(dt / 0.006)), h = dt / n;
    for (const p of this.parts) {
      if (p.to > 0) { /* still in the ground, knocked askew */ for (let i = 0; i < n; i++) { p.lv += ((p.to - p.lean) * 420 - p.lv * 16) * h; p.lean += p.lv * h; } p.b.set(p.home.x + p.dir.x * Math.sin(p.lean) * 0.711, Math.cos(p.lean) * 0.711, p.home.z + p.dir.z * Math.sin(p.lean) * 0.711); this.show(p); }
      if (!p.free) continue; const L = p.bail ? 0.108 : 0.711, rad = p.bail ? 0.011 : 0.019; let rest = true;
      for (let i = 0; i < n; i++) {
        /* a rod is two ends that keep their distance */ for (const [e, v] of [[p.a, p.va], [p.b, p.vb]] as const) { v.y -= 9.81 * h; e.addScaledVector(v, h); }
        const d = D1.subVectors(p.b, p.a), l = d.length(), k = (l - L) / l / 2; p.a.addScaledVector(d, k); p.b.addScaledVector(d, -k); p.va.addScaledVector(d, k / h); p.vb.addScaledVector(d, -k / h);
        for (const [e, v] of [[p.a, p.va], [p.b, p.vb]] as const) if (e.y < rad) { e.y = rad; if (v.y < 0) v.y *= v.y < -0.6 ? -0.3 : 0; const f = Math.exp(-h * 9) * (v.y > 0 ? 0.8 : 1); v.x *= f; v.z *= f; }
        p.spin += p.turn * h; if (p.a.y < rad + 0.004 && p.b.y < rad + 0.004) p.turn *= Math.exp(-h * 6);
      }
      if (p.va.lengthSq() + p.vb.lengthSq() > 0.012 || p.a.y > rad + 0.01 || p.b.y > rad + 0.01) rest = false; if (rest) p.free = false; this.show(p);
    }
  }
}
