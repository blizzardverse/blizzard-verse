import * as THREE from "three";
import type { Grade, Post } from "./post";
import { noiseTexture, slopeTexture, SLOPE_RANGE } from "./tex";
import { clamp } from "./util";
import { within } from "./net";
import { Pace } from "./pace";
import type { Quality } from "./sdk";

export type Tier = "low" | "medium" | "high";
export interface TierCfg { dpr: number; min: number; shadow: number; pbr: boolean; env: boolean; post: boolean; particles: number; density: number; far: number; aniso: number; detail: boolean }
/**
 * What each graphics setting really changes. Low is flat-lit with no shadows for cheap phones,
 * Medium adds physically based materials, reflections and shadows, High adds ambient occlusion,
 * bloom, colour grading, soft high-resolution shadows, surface detail and full density.
 */
export const TIERS: Record<Tier, TierCfg> = {
  low: { dpr: 1.15, min: 0.6, shadow: 0, pbr: false, env: false, post: false, particles: 0.4, density: 0.5, far: 0.66, aniso: 1, detail: false },
  medium: { dpr: 1.6, min: 0.65, shadow: 1024, pbr: true, env: true, post: false, particles: 0.75, density: 0.8, far: 0.86, aniso: 4, detail: false },
  high: { dpr: 2, min: 0.7, shadow: 2048, pbr: true, env: true, post: true, particles: 1, density: 1, far: 1, aniso: 8, detail: true },
};

/** Uniforms shared by every material, updated once per frame. */
export const U = {
  time: { value: 0 }, curve: { value: new THREE.Vector2() }, wind: { value: 0.12 }, snow: { value: 0 }, emit: { value: 1.6 }, night: { value: 0 }, detail: { value: 0 },
  rim: { value: new THREE.Color(0, 0, 0) }, noise: { value: null as THREE.Texture | null }, slope: { value: null as THREE.Texture | null }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, fogSun: { value: new THREE.Color(0, 0, 0) }, /** Sunlight as it comes through a leaf. */ sunC: { value: new THREE.Color(0, 0, 0) },
  /** Ground mist: density, how fast it thins with height, height it starts at. */ mist: { value: new THREE.Vector3(0, 1, 0) }, mistC: { value: new THREE.Color(0, 0, 0) },
};

const V_HEAD = /* glsl */ `
uniform float uTime, uWind; uniform vec2 uCurve; varying vec3 vWPos, vWNor;
#ifdef KIT
attribute vec4 _mat; varying vec4 vKit;
#endif`;
const V_SWAY = /* glsl */ `
#ifdef KIT
vKit=_mat;
if(_mat.w>.004){ vec3 ip=modelMatrix[3].xyz;
#ifdef USE_INSTANCING
ip+=(modelMatrix*vec4(instanceMatrix[3].xyz,0.)).xyz;
#endif
float sw=_mat.w*_mat.w*uWind; transformed.x+=(sin(uTime*1.9+ip.x*.8+ip.z*.6)+.4*sin(uTime*4.3+ip.z))*sw; transformed.z+=cos(uTime*1.5+ip.x*.5)*sw*.7; }
#endif`;
const V_TAIL = /* glsl */ `
{ vec4 wp=vec4(transformed,1.);
#ifdef USE_INSTANCING
wp=instanceMatrix*wp;
#endif
vWPos=(modelMatrix*wp).xyz;
#ifndef FLAT_SHADED
vWNor=normalize((vec4(transformedNormal,0.)*viewMatrix).xyz);
#else
vWNor=vec3(0.,1.,0.);
#endif
float cz=mvPosition.z*mvPosition.z; mvPosition.xy+=uCurve*cz; gl_Position=projectionMatrix*mvPosition; }`;
const F_HEAD = /* glsl */ `
uniform float uSnow, uEmit, uDetail, uTime, uNight; uniform vec3 uRim, uSunDir, uFogSun, uSunC, uMist, uMistC; uniform sampler2D uNoise, uSlope; varying vec3 vWPos, vWNor;
#ifdef KIT
varying vec4 vKit;
#endif`;
const F_COLOR = /* glsl */ `
float bvRough=-1.;
#ifdef LEAFY
{ vec2 tx=vMapUv*1024., dx=dFdx(tx), dy=dFdy(tx); diffuseColor.a*=1.+max(0.,.5*log2(max(dot(dx,dx),dot(dy,dy))))*.3; if(vMapUv.x+vMapUv.y<1.96) diffuseColor.rgb*=1.5; }
#endif
#ifdef DETAIL
{ vec3 an=abs(vWNor); vec2 nuv=an.y>.6?vWPos.xz:(an.x>an.z?vWPos.zy:vWPos.xy); vec4 nz=texture2D(uNoise,nuv*DETAIL); float v=(nz.r*.6+nz.g*.4-.5); diffuseColor.rgb*=1.+v*.34*uDetail; bvRough=nz.g; }
#endif
#ifdef SNOWY
{ vec4 nz=texture2D(uNoise,vWPos.xz*.11); float sn=smoothstep(.42,.72,vWNor.y+(nz.r-.5)*.5)*uSnow; float sp=texture2D(uNoise,vWPos.xz*.9).b; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.93,1.),sn); diffuseColor.rgb+=sp*sn*.5*uDetail; }
#endif`;
/* Relief from the shared noise: its slopes, read from a ready-made texture, turned into a normal by the screen derivatives. */
const F_BUMP = /* glsl */ `
#ifdef BUMP
{ vec3 an=abs(vWNor); vec3 px=dFdx(vWPos), py=dFdy(vWPos); vec2 bp, bx, by; if(an.y>.6){ bp=vWPos.xz; bx=px.xz; by=py.xz; } else if(an.x>an.z){ bp=vWPos.zy; bx=px.zy; by=py.zy; } else { bp=vWPos.xy; bx=px.xy; by=py.xy; } bp*=BUMPS; vec2 sl=(texture2D(uSlope,bp).rg*2.-1.004)*SLOPE_A+(texture2D(uSlope,bp*2.7+.3).ba*2.-1.004)*SLOPE_B; vec2 dh=vec2(dot(sl,bx),dot(sl,by))*BUMP*BUMPS; vec3 sx=dFdx(-vViewPosition), sy=dFdy(-vViewPosition), r1=cross(sy,normal), r2=cross(normal,sx); float dt=dot(sx,r1)*faceDirection; normal=normalize(abs(dt)*normal-sign(dt)*(dh.x*r1+dh.y*r2)); }
#endif`;
const F_EMIT = /* glsl */ `
#ifdef KIT
if(vKit.z>.51) totalEmissiveRadiance+=diffuseColor.rgb*(vKit.z-.5)*2.*uEmit; else if(vKit.z>.02) totalEmissiveRadiance+=mix(diffuseColor.rgb,vec3(1.,.68,.3),.8)*vKit.z*2.*uNight*uEmit*.75;
#endif
#if defined(LEAFY) && !defined(LITE)
{ float th=1.-smoothstep(-.35,.75,dot(normalize(vWNor),uSunDir)), bk=pow(max(dot(normalize(vWPos-cameraPosition),uSunDir),0.),3.); totalEmissiveRadiance+=diffuseColor.rgb*diffuseColor.rgb*uSunC*(th*.34+bk*.5)*step(vMapUv.x+vMapUv.y,1.96); }
#endif
#if defined(RIM) && !defined(LITE)
{ float fr=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.); totalEmissiveRadiance+=uRim*fr*(.35+.65*clamp(vWNor.y*.5+.5,0.,1.)); }
#endif`;
const F_FOG = /* glsl */ `
#ifdef USE_FOG
float fogFactor=smoothstep(fogNear,fogFar,vFogDepth); vec3 fc=fogColor;
#ifndef LITE
{ float sd=max(dot(normalize(vWPos-cameraPosition),uSunDir),0.); fc+=uFogSun*pow(sd,6.); }
#endif
gl_FragColor.rgb=mix(gl_FragColor.rgb,fc,fogFactor);
#ifndef LITE
if(uMist.x>0.){ float md=uMist.x*exp(-max(vWPos.y-uMist.z,0.)*uMist.y)*(1.-exp(-vFogDepth*.05)); float mn=texture2D(uNoise,vWPos.xz*.019+vec2(uTime*.0052,uTime*.0031)).a*.6+texture2D(uNoise,vWPos.xz*.047-vec2(uTime*.0083,uTime*.002)).r*.4; gl_FragColor.rgb=mix(gl_FragColor.rgb,uMistC,clamp(md*(.25+1.35*mn),0.,.94)); }
#endif
#endif`;

export interface UberOpts {
  /** Geometry carries baked roughness/metalness/emissive/sway from a kit. */ kit?: boolean;
  color?: THREE.ColorRepresentation; vertexColors?: boolean; rough?: number; metal?: number; map?: THREE.Texture | null; normalMap?: THREE.Texture | null; normalScale?: number; roughnessMap?: THREE.Texture | null;
  emissive?: THREE.ColorRepresentation; emissiveIntensity?: number; emissiveMap?: THREE.Texture | null; alphaMap?: THREE.Texture | null; alphaTest?: number;
  flat?: boolean; side?: THREE.Side; transparent?: boolean; opacity?: number; depthWrite?: boolean; polygonOffset?: number;
  /** Snow settles on upward faces. */ snowy?: boolean; /** Leaf cards: shaded as the round shape they stand for, light shines through them, and they keep their mass far away. */ leafy?: boolean; /** World-space surface grain; value is its scale. */ detail?: number; /** Real relief from the same grain: stone, bark, earth. About 0.3 to 1.5. */ bump?: number; fog?: boolean; env?: number; /** Soft edge light; on by default for props and characters, off for ground. */ rim?: boolean;
  /** MeshPhysicalMaterial extras (clearcoat, transmission, iridescence…). */ physical?: THREE.MeshPhysicalMaterialParameters;
}
type Mat = THREE.MeshStandardMaterial;

function patch(m: THREE.Material, o: UberOpts, lite: boolean) {
  const d: Record<string, string> = {}; if (o.kit) d.KIT = ""; if (o.snowy) d.SNOWY = ""; if (o.detail && !lite) d.DETAIL = o.detail.toFixed(4); if (o.bump && !lite) { d.SLOPE_A = ((0.6 * SLOPE_RANGE[0] * 256) / 255).toFixed(3); d.SLOPE_B = ((0.4 * 2.7 * SLOPE_RANGE[1] * 256) / 255).toFixed(3); d.BUMP = (o.bump * 0.05).toFixed(4); d.BUMPS = (o.detail || 0.6).toFixed(4); } if (o.leafy) d.LEAFY = ""; if (o.rim ?? o.kit) d.RIM = ""; if (lite) d.LITE = "";
  m.defines = { ...(m.defines ?? {}), ...d };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: U.time, uCurve: U.curve, uWind: U.wind, uSnow: U.snow, uEmit: U.emit, uNight: U.night, uDetail: U.detail, uRim: U.rim, uNoise: U.noise, uSlope: U.slope, uSunDir: U.sunDir, uFogSun: U.fogSun, uSunC: U.sunC, uMist: U.mist, uMistC: U.mistC });
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>" + V_HEAD).replace("#include <begin_vertex>", "#include <begin_vertex>" + V_SWAY).replace("#include <project_vertex>", "#include <project_vertex>" + V_TAIL);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>" + F_HEAD).replace("#include <color_fragment>", "#include <color_fragment>" + F_COLOR).replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>" + F_EMIT).replace("#include <fog_fragment>", F_FOG); if (o.leafy) s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal=normalize(vNormal);");
    if (!lite) s.fragmentShader = s.fragmentShader.replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>\n#ifdef KIT\nroughnessFactor=vKit.x*roughness; metalnessFactor=vKit.y;\n#endif\n#ifdef DETAIL\nroughnessFactor=clamp(roughnessFactor*(1.+(bvRough-.5)*.7*uDetail),.04,1.);\n#endif`).replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>" + F_BUMP).replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n#if defined(KIT) && defined(USE_CLEARCOAT)\nmaterial.clearcoat*=step(vKit.x,.4);\n#endif");
  };
  m.customProgramCacheKey = () => Object.keys(d).map((k) => k + d[k]).join("|");
}

/** Every game surface uses this. It owns a cheap twin that Low swaps in, so one scene serves all tiers. */
export function uber(o: UberOpts = {}): Mat {
  const shared: any = { color: o.color ?? 0xffffff, vertexColors: o.vertexColors ?? !!o.kit, map: o.map ?? null, side: o.side ?? THREE.FrontSide, transparent: !!o.transparent, opacity: o.opacity ?? 1, fog: o.fog !== false, emissive: o.emissive ?? 0x000000, emissiveIntensity: o.emissiveIntensity ?? 1, emissiveMap: o.emissiveMap ?? null, alphaMap: o.alphaMap ?? null, alphaTest: o.alphaTest ?? 0, flatShading: !!o.flat };
  if (o.depthWrite !== undefined) shared.depthWrite = o.depthWrite;
  if (o.polygonOffset) { shared.polygonOffset = true; shared.polygonOffsetFactor = o.polygonOffset; shared.polygonOffsetUnits = o.polygonOffset; }
  const p: any = { ...shared, roughness: o.rough ?? (o.kit ? 1 : 0.7), metalness: o.metal ?? 0, normalMap: o.normalMap ?? null, roughnessMap: o.roughnessMap ?? null };
  const hi: any = o.physical ? new THREE.MeshPhysicalMaterial({ ...p, ...o.physical }) : new THREE.MeshStandardMaterial(p);
  if (o.normalMap) hi.normalScale.setScalar(o.normalScale ?? 1); if (o.env !== undefined) hi.envMapIntensity = o.env;
  const lo = new THREE.MeshLambertMaterial(shared);
  patch(hi, o, false); patch(lo, o, true); hi.userData.lo = lo; lo.userData.hi = hi; return hi;
}
/** Change a live property on both versions of a material. */
export function both(m: THREE.Material | THREE.Material[], f: (m: any) => void) { const x: any = Array.isArray(m) ? m[0] : m; f(x); if (x.userData.lo) f(x.userData.lo); if (x.userData.hi) f(x.userData.hi); }
/** Unlit colour that still bends with the world and can bloom (values above 1 glow on High). */
export function glow(color: THREE.ColorRepresentation, k = 1, o: { transparent?: boolean; opacity?: number; additive?: boolean; map?: THREE.Texture; side?: THREE.Side; depthWrite?: boolean; vertexColors?: boolean; fog?: boolean } = {}) {
  const c = new THREE.Color(color).multiplyScalar(k), m = new THREE.MeshBasicMaterial({ color: c, transparent: !!(o.transparent || o.additive), opacity: o.opacity ?? 1, blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending, map: o.map ?? null, side: o.side ?? THREE.FrontSide, depthWrite: o.depthWrite ?? !(o.transparent || o.additive), vertexColors: !!o.vertexColors, fog: o.fog !== false });
  bend(m); return m;
}
/** Makes any stock material follow the curved horizon. */
export function bend(m: THREE.Material) {
  m.onBeforeCompile = (s) => { s.uniforms.uCurve = U.curve; s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform vec2 uCurve;").replace("#include <project_vertex>", "#include <project_vertex>\nmvPosition.xy+=uCurve*mvPosition.z*mvPosition.z; gl_Position=projectionMatrix*mvPosition;"); };
  m.customProgramCacheKey = () => "bend"; return m;
}

/**
 * Without the effects of High, materials do the game's contrast and colour themselves as their last step.
 * The numbers are written into the shader text, so this costs no uniforms; a game sets its grade before anything compiles.
 */
const toneFor = (g: Grade) => {
  const s = (g.saturation ?? 1.1).toFixed(3), c = (g.contrast ?? 1.06).toFixed(3);
  THREE.ShaderChunk.tonemapping_fragment = `#if defined( TONE_MAPPING )
	gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
#ifndef LITE
	{ vec3 q = pow( clamp( gl_FragColor.rgb, 0., 1. ), vec3( .4545 ) ); q = mix( vec3( dot( q, vec3( .299, .587, .114 ) ) ), q, ${s} ); gl_FragColor.rgb = pow( max( ( q - .5 ) * ${c} + .5, 0. ), vec3( 2.2 ) ); }
#endif
#endif`;
};

export interface World {
  top: string; mid: string; bot?: string; sun?: { dir: [number, number, number]; color?: string; power?: number; size?: number; glow?: number };
  hemi?: { sky?: string; ground?: string; power?: number; /** Its strength on Low, where no reflections add light. */ low?: number }; fog?: { color?: string; near: number; far: number; sun?: number }; env?: number;
  clouds?: number; cloudColor?: string; /** Snow-capped ranges drawn into the sky: [base elevation, height, colour]. */ hills?: [number, number, string]; stars?: number; aurora?: number; curve?: [number, number]; snow?: number; wind?: number; rim?: string; rimPower?: number; exposure?: number; emit?: number; /** 0..1, brings windows and street lamps up. */ night?: number; grade?: Grade;
  /** Mist drifting over the ground: colour, density (about 0.5 to 1.2), how fast it thins with height, height it starts at. */ mist?: { color: string; density: number; thin?: number; base?: number };
}
const SKY_V = /* glsl */ `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`;
const SKY_F = /* glsl */ `
uniform vec3 cTop,cMid,cBot,cSun,cCloud,sunDir; uniform float sunSize,sunGlow,clouds,stars,aurora,uTime,boost,hillY,hillH; uniform vec3 cHill; uniform sampler2D uNoise; varying vec3 vD;
void main(){ vec3 d=normalize(vD); float h=d.y; vec3 c=h>0.?mix(cMid,cTop,pow(clamp(h*1.25,0.,1.),.62)):mix(cMid,cBot,pow(clamp(-h*2.5,0.,1.),.7));
float s=max(dot(d,sunDir),0.);
if(stars>0.&&h>0.){ vec2 q=d.xz/(1.+h)*3.; float st=texture2D(uNoise,q*1.7).b*texture2D(uNoise,q*.61+.3).g; c+=vec3(.85,.92,1.)*pow(st,3.)*stars*9.*smoothstep(0.,.3,h); }
if(aurora>0.&&h>.03){ vec2 q=d.xz/(h+.35); float w=texture2D(uNoise,vec2(q.x*.055+uTime*.0035,q.y*.02)).r+texture2D(uNoise,vec2(q.x*.13-uTime*.005,.3)).r*.5; float b=smoothstep(.62,.84,w)*smoothstep(1.12,.84,w); float ray=.6+.4*texture2D(uNoise,vec2(q.x*.7,uTime*.012)).g; vec3 ac=mix(vec3(.12,.95,.62),vec3(.45,.35,1.),smoothstep(.12,.75,h)); c+=ac*b*ray*aurora*smoothstep(.03,.22,h)*smoothstep(1.,.35,h); }
c+=cSun*(pow(s,8.)*.18+pow(s,48.)*.35)*sunGlow; c+=cSun*smoothstep(1.-sunSize,1.-sunSize*.72,s)*3.*boost;
if(clouds>0.&&h>.01){ vec2 p=d.xz/(h+.16); float n=texture2D(uNoise,p*.045+uTime*.0012).r*.62+texture2D(uNoise,p*.15-uTime*.002).g*.38; float m=smoothstep(.5,.74,n)*smoothstep(.01,.2,h)*clouds; float lit=smoothstep(.45,.8,n); c=mix(c,cCloud*(1.12-lit*.32)+cSun*pow(s,4.)*.45,m); }
if(hillH>0.){ float az=atan(d.x,d.z)*.15915; vec3 lightC=mix(cMid,vec3(1.),.35)*(.25+.75*clamp(dot(cMid,vec3(.33))*1.6,0.,1.)); for(int i=0;i<3;i++){ float f=float(i), e=.0011; vec2 q=vec2(az*(3.+f),.13+f*.27); vec4 A=texture2D(uNoise,q), B=texture2D(uNoise,q+vec2(e*8.,0.)); float r0=A.a*.6+A.r*.4, r1=B.a*.6+B.r*.4, fine=texture2D(uNoise,vec2(az*(17.+f*6.),.35+f*.2)).a; float n=pow(r0,1.5)+fine*.09; float top=hillY+hillH*(1.12-f*.3)*n; float mask=smoothstep(top+.0016,top-.0016,h); vec3 hc=mix(cMid,cHill,.36+f*.22); float depth=clamp((top-h)/hillH,0.,1.); float g1=texture2D(uNoise,vec2(az*(5.+f*2.)+depth*.42*(sunDir.x>0.?1.:-1.),depth*.55+f*.31)).a, g2=texture2D(uNoise,vec2(az*(13.+f*3.)-depth*.5,depth*1.1+f*.17)).a; float side=smoothstep(.42,.86,g1*.65+g2*.35); float cap=smoothstep(.4,.12,depth+(g2-.6)*.22); hc=mix(hc*(.8+side*.34),lightC*(.74+side*.4),cap*.8); hc=mix(hc,cMid,smoothstep(.1,.95,depth)*.8); c=mix(c,hc,mask); } }
gl_FragColor=vec4(c,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;

export class Gfx {
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera: THREE.PerspectiveCamera; tier: Tier = "medium"; cfg = TIERS.medium; quality: Quality = "auto";
  sun = new THREE.DirectionalLight(0xffffff, 3); hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1); sky: THREE.Mesh; world!: World; scale = 1; w = 1; h = 1;
  shadowSize = 26; onTier: ((t: Tier) => void)[] = []; private post: Post | null = null; private postLoading = false; private envs = new Map<string, THREE.Texture>(); private skyMat: THREE.ShaderMaterial;
  private pace = new Pace(); private busy = 0; private first: Tier = "medium"; private downs = 0; private follow = new THREE.Vector3(); gpu = "";
  constructor(canvas: HTMLCanvasElement, fov = 55) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", alpha: false, stencil: false });
    this.renderer.shadowMap.type = THREE.PCFShadowMap; this.renderer.toneMapping = THREE.NeutralToneMapping; this.renderer.info.autoReset = false;
    this.camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 600);
    this.skyMat = new THREE.ShaderMaterial({ vertexShader: SKY_V, fragmentShader: SKY_F, side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { cTop: { value: new THREE.Color() }, cMid: { value: new THREE.Color() }, cBot: { value: new THREE.Color() }, cSun: { value: new THREE.Color() }, cCloud: { value: new THREE.Color() }, sunDir: U.sunDir, sunSize: { value: 0.0012 }, sunGlow: { value: 1 }, clouds: { value: 0 }, stars: { value: 0 }, aurora: { value: 0 }, uTime: U.time, uNoise: U.noise, boost: { value: 1 }, hillY: { value: 0 }, hillH: { value: 0 }, cHill: { value: new THREE.Color() } } });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), this.skyMat); this.sky.frustumCulled = false; this.sky.renderOrder = 900; this.sky.matrixAutoUpdate = false;
    { const n = noiseTexture(256); U.noise.value = n; U.slope.value = slopeTexture(n); } this.scene.add(this.sky, this.sun, this.sun.target, this.hemi);
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.035; this.sun.shadow.radius = 2.5;
  }
  /** Picks a starting tier from the GPU name, memory and core count. The frame-time monitor corrects it later. */
  detect(): Tier {
    const gl = this.renderer.getContext(), ext = gl.getExtension("WEBGL_debug_renderer_info"); const g = (this.gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).toLowerCase());
    const mem = (navigator as any).deviceMemory ?? 4, cores = navigator.hardwareConcurrency ?? 4, touch = matchMedia("(pointer: coarse)").matches;
    if (/swiftshader|llvmpipe|software|basic render/.test(g)) return "low";
    if (/mali-(4|t|g3|g5[0-2])|adreno \(tm\) [2-5]\d\d|adreno [2-5]\d\d|powervr|videocore|tegra|sgx/.test(g) || mem <= 2 || cores <= 2) return "low";
    if (/rtx|gtx (9|1[0-9])|radeon(\(tm\))? (rx|pro|6[68]0m|7[68]0m|8[0-9]{1,2}0[ms]|890m)|apple m\d|arc\b/.test(g)) return "high";
    if (/apple gpu/.test(g)) return cores >= 6 ? "high" : "medium";
    if (/adreno \(tm\) (7[3-9]|8)|mali-g7(1[0-9]|8)|mali-g6[1-9]\d|immortalis|xclipse/.test(g)) return touch && mem < 6 ? "medium" : "high";
    return "medium";
  }
  async setQuality(q: Quality) { this.quality = q; this.downs = 0; this.scale = 1; this.pace.reset(); await this.setTier((this.first = q === "auto" ? this.detect() : q)); }
  async setTier(t: Tier) { this.busy++; try { await this.change(t); } finally { this.busy--; this.pace.settle(); } }
  private async change(t: Tier) {
    this.tier = t; this.cfg = TIERS[t]; const c = this.cfg, r = this.renderer;
    r.shadowMap.enabled = c.shadow > 0; this.sun.castShadow = c.shadow > 0; if (c.shadow) { this.sun.shadow.mapSize.set(c.shadow, c.shadow); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null as any; }
    U.detail.value = c.detail ? 1 : 0; this.swap(this.scene);
    if (c.post && !this.post && !this.postLoading) { this.postLoading = true; await within(import("./post").then(({ Post: P }) => { this.post = new P(r, this.scene, this.camera); this.post.set(this.world?.grade ?? {}); this.post.resize(this.w, this.h); }).catch((e: unknown) => console.warn("effects unavailable", e)).finally(() => { this.postLoading = false; }), 8000, undefined); }
    if (this.world) this.setWorld(this.world); this.resize(); for (const f of this.onTier) f(t);
  }
  /** Low uses the cheap twin of each material; Medium and High use the physically based one. */
  swap(root: THREE.Object3D) {
    const pbr = this.cfg.pbr, one = (m: any) => (pbr ? (m.userData.hi ?? m) : (m.userData.lo ?? m));
    root.traverse((o: any) => { if (!o.material) return; o.material = Array.isArray(o.material) ? o.material.map(one) : one(o.material); const mm = Array.isArray(o.material) ? o.material : [o.material]; for (const m of mm) m.needsUpdate = true; });
  }
  setWorld(w: World) {
    this.world = w; const u = this.skyMat.uniforms as any, sun = w.sun ?? { dir: [0.4, 0.8, 0.3] }; const c = (v: string) => new THREE.Color(v);
    u.cTop.value.set(w.top); u.cMid.value.set(w.mid); u.cBot.value.set(w.bot ?? w.mid); u.cSun.value.set(sun.color ?? "#fff3dc"); u.cCloud.value.set(w.cloudColor ?? "#ffffff"); U.sunDir.value.set(...sun.dir).normalize();
    u.sunSize.value = sun.size ?? 0.0012; u.sunGlow.value = sun.glow ?? 1; u.clouds.value = this.tier === "low" ? 0 : (w.clouds ?? 0); u.hillY.value = w.hills?.[0] ?? 0; u.hillH.value = w.hills?.[1] ?? 0; u.cHill.value.set(w.hills?.[2] ?? "#8899bb"); u.stars.value = w.stars ?? 0; u.aurora.value = this.tier === "low" ? (w.aurora ?? 0) * 0.6 : (w.aurora ?? 0);
    this.sun.color.set(sun.color ?? "#fff3dc"); const h = w.hemi ?? {}; this.hemi.color.set(h.sky ?? w.top); this.hemi.groundColor.set(h.ground ?? w.bot ?? "#555555");
    const pbr = this.cfg.pbr; U.sunC.value.copy(this.sun.color).multiplyScalar((sun.power ?? 3) * 0.3); this.sun.intensity = (sun.power ?? 3) * (pbr ? 1 : 0.92); this.hemi.intensity = pbr ? (h.power ?? 1) * 0.55 : (h.low ?? h.power ?? 1) * 1.75;
    if (w.fog) { const k = w.fog.far > 105 ? this.cfg.far : 1; this.scene.fog = new THREE.Fog(c(w.fog.color ?? w.mid), w.fog.near * k, w.fog.far * k); U.fogSun.value.set(sun.color ?? "#fff3dc").multiplyScalar(w.fog.sun ?? 0.25); this.camera.far = Math.max(60, w.fog.far * k * 1.25); this.camera.updateProjectionMatrix(); } else this.scene.fog = null;
    U.curve.value.set(...(w.curve ?? [0, 0])); U.snow.value = w.snow ?? 0; U.wind.value = w.wind ?? 0.12; U.emit.value = w.emit ?? 1.6; U.night.value = w.night ?? 0; U.rim.value.set(w.rim ?? "#000000").multiplyScalar(w.rimPower ?? 0.5);
    this.renderer.toneMappingExposure = w.exposure ?? 1; if (this.cfg.env) { this.scene.environment = this.bakeEnv(w); (this.scene as any).environmentIntensity = w.env ?? 0.75; } else this.scene.environment = null;
    const m = w.mist; U.mist.value.set(m?.density ?? 0, m?.thin ?? 1.1, m?.base ?? 0); U.mistC.value.set(m?.color ?? "#000000"); this.post?.set(w.grade ?? {}); toneFor(w.grade ?? {});
  }
  /** Smooth change between two moods (day into dusk into night). Reflections swap at the halfway point. */
  blend(a: World, b: World, k: number) {
    const u = this.skyMat.uniforms as any, m = (x: string | undefined, y: string | undefined, d = "#ffffff") => new THREE.Color(x ?? d).lerp(new THREE.Color(y ?? d), k), n = (x: number | undefined, y: number | undefined, d = 0) => (x ?? d) + ((y ?? d) - (x ?? d)) * k, sa: NonNullable<World["sun"]> = a.sun ?? { dir: [0, 1, 0] }, sb: NonNullable<World["sun"]> = b.sun ?? sa, pbr = this.cfg.pbr;
    u.cTop.value.copy(m(a.top, b.top)); u.cMid.value.copy(m(a.mid, b.mid)); u.cBot.value.copy(m(a.bot ?? a.mid, b.bot ?? b.mid)); const sc = m(sa.color, sb.color, "#fff3dc"); u.cSun.value.copy(sc); u.cCloud.value.copy(m(a.cloudColor, b.cloudColor)); U.sunDir.value.set(...(sa.dir as [number, number, number])).lerp(new THREE.Vector3(...(sb.dir as [number, number, number])), k).normalize(); u.sunSize.value = n(sa.size, sb.size, 0.0012); u.sunGlow.value = n(sa.glow, sb.glow, 1); if (this.tier !== "low") u.clouds.value = n(a.clouds, b.clouds); u.stars.value = n(a.stars, b.stars); u.aurora.value = n(a.aurora, b.aurora) * (this.tier === "low" ? 0.6 : 1); if (a.hills && b.hills) u.cHill.value.copy(m(a.hills[2], b.hills[2]));
    this.sun.color.copy(sc); this.sun.intensity = n(sa.power, sb.power, 3) * (pbr ? 1 : 0.92); U.sunC.value.copy(sc).multiplyScalar(n(sa.power, sb.power, 3) * 0.3); this.hemi.color.copy(m(a.hemi?.sky ?? a.top, b.hemi?.sky ?? b.top)); this.hemi.groundColor.copy(m(a.hemi?.ground ?? a.bot, b.hemi?.ground ?? b.bot, "#555555")); this.hemi.intensity = n(a.hemi?.power, b.hemi?.power, 1) * (pbr ? 0.55 : 1.75);
    const f = this.scene.fog as THREE.Fog | null; if (f) f.color.copy(m(a.fog?.color ?? a.mid, b.fog?.color ?? b.mid)); U.fogSun.value.copy(sc).multiplyScalar(n(a.fog?.sun, b.fog?.sun, 0.25)); U.emit.value = n(a.emit, b.emit, 1.6); U.night.value = n(a.night, b.night); U.rim.value.copy(m(a.rim, b.rim, "#000000")).multiplyScalar(n(a.rimPower, b.rimPower, 0.5));
    if (a.mist || b.mist) { U.mist.value.x = n(a.mist?.density, b.mist?.density); U.mistC.value.copy(m(a.mist?.color ?? b.mist?.color, b.mist?.color ?? a.mist?.color)); }
    if (this.cfg.env) { const t = this.bakeEnv(k < 0.5 ? a : b); if (this.scene.environment !== t) this.scene.environment = t; (this.scene as any).environmentIntensity = n(a.env, b.env, 0.75); }
  }
  /** Reflections come from the game's own sky, so metal, glass and ice always match the scene. */
  bakeEnv(w: World) {
    const key = [w.top, w.mid, w.bot, w.sun?.dir, w.sun?.color].join(); const had = this.envs.get(key); if (had) return had;
    const s = new THREE.Scene(), m = this.skyMat.clone(); const mu = m.uniforms as any; mu.cTop.value = new THREE.Color(w.top); mu.cMid.value = new THREE.Color(w.mid); mu.cBot.value = new THREE.Color(w.bot ?? w.mid); mu.cSun.value = new THREE.Color(w.sun?.color ?? "#fff3dc"); mu.cCloud.value = new THREE.Color(w.cloudColor ?? "#ffffff"); m.uniforms.sunDir = { value: new THREE.Vector3(...(w.sun?.dir ?? [0.4, 0.8, 0.3])).normalize() }; m.uniforms.uNoise = U.noise as any; m.uniforms.sunSize!.value = 0.02; m.uniforms.boost!.value = 2.2; m.uniforms.stars!.value = 0; m.uniforms.hillH!.value = 0; m.uniforms.aurora!.value = (w.aurora ?? 0) * 1.4; m.uniforms.clouds!.value = Math.max(0.5, w.clouds ?? 0.5); m.toneMapped = false;
    s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), m)); const card = new THREE.Mesh(new THREE.PlaneGeometry(9, 3), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.2, 3.2), side: THREE.DoubleSide, toneMapped: false })); card.position.set(-5, 5.5, 3); card.lookAt(0, 0, 0); s.add(card);
    const tm = this.renderer.toneMapping; this.renderer.toneMapping = THREE.NoToneMapping; const pm = new THREE.PMREMGenerator(this.renderer), t = pm.fromScene(s, 0.02, 0.1, 50).texture; pm.dispose(); this.renderer.toneMapping = tm; this.envs.set(key, t); return t;
  }
  /** Keeps the shadow map tight around the action; snapped to texels so edges don't crawl. */
  track(p: THREE.Vector3, size = this.shadowSize) {
    const s = this.sun, cam = s.shadow.camera; if (cam.right !== size) { cam.left = cam.bottom = -size; cam.right = cam.top = size; cam.near = 1; cam.far = size * 6; cam.updateProjectionMatrix(); }
    const step = (size * 2) / Math.max(256, s.shadow.mapSize.x); this.follow.set(Math.round(p.x / step) * step, Math.round(p.y / step) * step, Math.round(p.z / step) * step); s.target.position.copy(this.follow); s.position.copy(this.follow).addScaledVector(U.sunDir.value, size * 3); s.target.updateMatrixWorld();
  }
  resize(w = this.w, h = this.h) {
    this.w = Math.max(1, w); this.h = Math.max(1, h); const pr = Math.min(window.devicePixelRatio || 1, this.cfg.dpr) * this.scale; this.renderer.setPixelRatio(pr); this.renderer.setSize(this.w, this.h, false); this.post?.resize(this.w, this.h); this.camera.aspect = this.w / this.h; this.camera.updateProjectionMatrix();
  }
  /** Watches real frame times (`pace.ts`): trims the resolution, drops a tier in Auto, and gives both back when there is time to spare. */
  monitor(ms: number) {
    if (this.busy) return; const s = this.pace.next(ms, { scale: this.scale, min: this.cfg.min, lower: this.quality === "auto" && this.tier !== "low" && this.downs < 2 }); if (s === null) return;
    if (s === "lower") { this.downs++; this.scale = 1; void this.setTier(this.tier === "high" ? "medium" : "low"); }
    else if (s === "back") { this.downs = 0; this.scale = 1; if (this.tier !== this.first) void this.setTier(this.first); else this.resize(); }
    else { this.scale = s; this.resize(); }
  }
  /** Moves shader time without drawing (used when a test fast-forwards). */
  advance(dt: number) { U.time.value += dt; }
  render(dt: number) { this.renderer.info.reset(); U.time.value += dt; if (this.cfg.post && this.post) { this.renderer.toneMapping = THREE.NoToneMapping; this.post.render(dt); } else { this.renderer.toneMapping = THREE.NeutralToneMapping; this.renderer.render(this.scene, this.camera); } }
  /** Compiles every shader up front and in the background, so nothing stutters the first time it appears. Gives up waiting after a while; the rest then compiles as it is drawn. */
  async warm() {
    const r = this.renderer, into = this.cfg.post && this.post ? this.post.composer.inputBuffer : null; r.toneMapping = into ? THREE.NoToneMapping : THREE.NeutralToneMapping; r.setRenderTarget(into); let all: Promise<unknown> = Promise.resolve();
    try { all = r.compileAsync(this.scene, this.camera).catch(() => undefined); } catch { /* compile lazily instead */ } finally { r.setRenderTarget(null); } await within(all, 6000, undefined);
  }
  /** The driver came back after a reset: everything drawn once, such as reflections, has to be drawn again. */
  async revived() { this.envs.clear(); this.post?.dispose(); this.post = null; await this.setTier(this.tier); }
  /** World point → CSS pixels, for HTML labels. */
  project(v: THREE.Vector3) { const p = v.clone().project(this.camera); return { x: (p.x * 0.5 + 0.5) * this.w, y: (-p.y * 0.5 + 0.5) * this.h, on: p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1 }; }
  /** Field of view that keeps `width` world units visible at `dist`, whatever the screen shape. */
  fitFov(width: number, dist: number, minV: number, maxV = 95) { const hv = 2 * Math.atan(width / 2 / dist), v = (2 * Math.atan(Math.tan(hv / 2) / this.camera.aspect) * 180) / Math.PI; return clamp(v, minV, maxV); }
}
