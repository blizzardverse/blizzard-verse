import * as THREE from "three";
import { Rng } from "../../engine/util";
import { U, type Gfx, type Tier } from "../../engine/gfx";
import { asset } from "../../engine/kit";
import { L, SHADE } from "./ground";
import type { Seat } from "./stadium";
/* The crowd. 48 people, women and men, old and young, were filmed in 24 moments each: sitting, talking, clapping, leaping up, waving, taking pictures, despairing. Every seat gets one of them
   with clothes, size, rhythm and temper of its own, and a side to cheer for; what each does follows from the game. */
const WHO = 48, MOMENTS = 24, COUNT: Record<Tier, number> = { low: 4200, medium: 9000, high: 17000 };
const WOMEN = new Set([1, 4, 7, 10, 12, 14, 17, 20, 23, 26, 29, 31, 33, 36, 38, 41, 43, 45, 47]), ARAB = new Set([18, 23, 28, 21]);
const VERT = /* glsl */ `
attribute vec3 iPos; attribute vec4 iWho; attribute vec4 iTint; uniform float uT; uniform vec3 uRight; uniform vec4 uMood; /* cheer A, cheer B, clap A, clap B */ uniform vec4 uMood2; /* woe A, woe B, wave angle, wave on */ uniform vec3 uSunDir,uAmb,uSun; uniform float uLamps,uFlip; varying vec2 vA,vB; varying float vK,vF; varying vec3 vT,vL; ${SHADE}
void main(){ vec3 iP=iPos*vec3(uFlip,1.,uFlip); float side=mod(iWho.w,2.), mir=floor(iWho.w*.5)>.5?-1.:1., temper=fract(iWho.y*7.13+iWho.z*3.7), other=fract(iWho.y*3.31+iWho.z*9.1); float cheer=side<.5?uMood.x:uMood.y, clap=side<.5?uMood.z:uMood.w, woe=side<.5?uMood2.x:uMood2.y;
float an=atan(iP.x,-iP.z), dw=abs(mod(an-uMood2.z+3.14159,6.28318)-3.14159), wave=uMood2.w*(1.-smoothstep(.12,.30,dw)); float f0,f1,k,hop=0.;
if(max(cheer,wave)>temper*.94+.03){ float t=uT*(5.6+3.*other)+iWho.z*8.; f0=10.+floor(mod(t,8.)); f1=10.+floor(mod(t+1.,8.)); k=fract(t); hop=abs(sin(uT*(5.+3.*other)+iWho.z*6.3))*.16*step(.35,other)*max(cheer,wave); }
else if(woe>temper){ float t=uT*.55+iWho.z*2.; f0=22.+floor(mod(t,2.)); f1=22.+floor(mod(t+1.,2.)); k=smoothstep(.7,1.,fract(t)); }
else if(clap>other){ float t=uT*(12.5+3.5*temper)+iWho.z*4.; f0=6.+floor(mod(t,4.)); f1=6.+floor(mod(t+1.,4.)); k=fract(t); }
else if(fract(temper*17.7)<.045){ float t=uT*(1.6+other)+iWho.z*4.; f0=18.+floor(mod(t,4.)); f1=18.+floor(mod(t+1.,4.)); k=fract(t); }
else { float t=uT*(.16+.26*other)+iWho.z*6.; f0=floor(mod(t,6.)); f1=floor(mod(t+1.,6.)); k=smoothstep(.62,1.,fract(t)); }
float sz=.95+.12*other; vec3 p=iP+uRight*(position.x*1.2*sz)+vec3(0.,position.y*2.4*sz+hop-.02,0.); vec2 q=vec2(position.x*mir+.5,1.-position.y); q=q*vec2(.96,.985)+vec2(.02,.0075); vA=vec2((iWho.x+q.x)/${WHO}.,1.-(f0+q.y)/${MOMENTS}.); vB=vec2((iWho.x+q.x)/${WHO}.,1.-(f1+q.y)/${MOMENTS}.); vK=k; vT=iTint.rgb*iTint.rgb;
float sky=mix(openSky(iP+vec3(0.,1.2,0.),uSunDir),.85,uLamps); vL=(uAmb*(.74+.40*position.y)+uSun*(.10+.90*sky)*(.55+.25*position.y))*(.86+.28*other); vec4 mv=viewMatrix*vec4(p,1.); vF=-mv.z; gl_Position=projectionMatrix*mv; }`;
const FRAG = /* glsl */ `
uniform sampler2D map; uniform vec3 fogColor; uniform float fogNear,fogFar; varying vec2 vA,vB; varying float vK,vF; varying vec3 vT,vL;
void main(){ vec4 a=texture2D(map,vA), b=texture2D(map,vB), c=mix(a,b,vK); vec2 d=fwidth(vA)*vec2(2304.); float lod=max(0.,log2(max(d.x,d.y))); if(c.a*(1.+lod*.30)<.46) discard; c.rgb=mix(a.rgb*a.a,b.rgb*b.a,vK)/max(c.a,.001); float mx=max(c.r,max(c.g,c.b)), mn=min(c.r,min(c.g,c.b)); /* cloth that was filmed grey takes the person's colour */ float w=1.-smoothstep(.10,.24,(mx-mn)/max(mx,.02)); vec3 col=mix(c.rgb,c.rgb*vT*1.35,w)*vL; col=mix(col,fogColor,smoothstep(fogNear,fogFar,vF)); gl_FragColor=vec4(col,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;
export class Fans {
  mesh: THREE.Mesh; private g = new THREE.InstancedBufferGeometry(); private u: Record<string, THREE.IUniform>; private n: number; private want = { cheer: [0, 0], clap: [0, 0], woe: [0, 0] }; private hold = [0, 0, 0, 0, 0, 0]; private waveT = -1; private idle = 0; excited = 0;
  static async pictures(): Promise<{ big: () => Promise<THREE.Texture>; small: THREE.Texture }> { const get = (f: string) => new THREE.TextureLoader().loadAsync(asset(`people/${f}`)).then((t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 2; return t; }); return { small: await get("crowd-s.webp"), big: () => get("crowd.webp") }; }
  constructor(private gfx: Gfx, seats: Seat[], tex: THREE.Texture, seed: number, private place: { warm: boolean; arab: boolean }) {
    const r = new Rng(seed), base = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), all = seats.slice(); for (let i = all.length - 1; i > 0; i--) { const k = Math.floor(r.next() * (i + 1)); [all[i], all[k]] = [all[k]!, all[i]!]; }
    /* lower decks first: they are the ones you look at */ const max = COUNT.high; all.sort((a, b) => (a.bank ? -1 : a.tier) - (b.bank ? -1 : b.tier) || 0); const near = all.filter((s) => s.bank || s.tier === 0), rest = all.filter((s) => !s.bank && s.tier > 0), mixd: Seat[] = []; { let i = 0, k = 0; const share = Math.max(0.35, near.length / Math.max(1, all.length)); while (mixd.length < max && (i < near.length || k < rest.length)) mixd.push(i < near.length && (r.next() < share + 0.18 || k >= rest.length) ? near[i++]! : rest[k++]!); } const list = mixd; this.n = list.length;
    const P = new Float32Array(this.n * 3), W = new Float32Array(this.n * 4); list.forEach((s, i) => { P[i * 3] = s.x; P[i * 3 + 1] = s.y; P[i * 3 + 2] = s.z; let who = Math.floor(r.next() * WHO); if (!place.arab && ARAB.has(who) && r.next() < 0.93) who = (who + 1 + Math.floor(r.next() * 9)) % WHO; W[i * 4] = who; W[i * 4 + 1] = r.next(); W[i * 4 + 2] = r.next(); W[i * 4 + 3] = (r.next() < 0.5 ? 0 : 1) + (r.next() < 0.5 ? 0 : 2); });
    this.g.setAttribute("position", base.attributes.position!); this.g.setIndex(base.index); this.g.setAttribute("iPos", new THREE.InstancedBufferAttribute(P, 3)); this.g.setAttribute("iWho", new THREE.InstancedBufferAttribute(W, 4)); this.g.setAttribute("iTint", new THREE.InstancedBufferAttribute(new Uint8Array(this.n * 4), 4, true));
    this.u = { map: { value: tex }, uT: U.time, uRight: { value: new THREE.Vector3(1, 0, 0) }, uMood: { value: new THREE.Vector4() }, uMood2: { value: new THREE.Vector4(0, 0, 0, 0) }, uSunDir: U.sunDir, uAmb: { value: new THREE.Color(1, 1, 1) }, uSun: { value: new THREE.Color(1, 1, 1) }, uLamps: L.uLamps, uFlip: { value: 1 }, uRing: L.uRing, fogColor: { value: new THREE.Color() }, fogNear: { value: 1e4 }, fogFar: { value: 2e4 } };
    this.mesh = new THREE.Mesh(this.g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.u, side: THREE.DoubleSide })); this.mesh.frustumCulled = false; this.tier(gfx.tier);
  }
  tier(t: Tier) { this.g.instanceCount = Math.min(this.n, COUNT[t]); }
  /** The ground has turned half round. */
  turn(on: boolean) { this.u.uFlip!.value = on ? -1 : 1; }
  picture(t: THREE.Texture) { this.u.map!.value = t; }
  /** Shirts: the colours of the two sides, and everything else people wear. `home` is the share that cheers for the first side. */
  dress(a: string, b: string, home: number, seed = 5) {
    const r = new Rng(seed), W = this.g.attributes.iWho as THREE.InstancedBufferAttribute, T = this.g.attributes.iTint as THREE.InstancedBufferAttribute, c = new THREE.Color(), A = new THREE.Color(a), B = new THREE.Color(b), pal = ["#ffffff", "#f2efe6", "#22262e", "#3b4a66", "#c9382f", "#e6b52e", "#2f7d4f", "#f08a34", "#8b2f5c", "#76b6de", "#d9a7b8", "#6b4d38", "#9aa3ab"].map((x) => new THREE.Color(x));
    for (let i = 0; i < this.n; i++) { const side = r.next() < home ? 0 : 1, w = W.getW(i), k = r.next(), own = side ? B : A; W.setW(i, side + (w >= 2 ? 2 : 0)); c.copy(k < 0.46 ? own : pal[Math.floor(r.next() * pal.length)]!); if (WOMEN.has(W.getX(i)) && k > 0.46 && r.next() < 0.5) c.setHSL(r.next(), 0.55 + r.next() * 0.3, 0.45 + r.next() * 0.2); const j = 0.82 + r.next() * 0.36; c.multiplyScalar(j); T.setXYZW(i, Math.sqrt(Math.min(1, c.r)), Math.sqrt(Math.min(1, c.g)), Math.sqrt(Math.min(1, c.b)), 1); }
    W.needsUpdate = T.needsUpdate = true;
  }
  /** Something happened: 0 the first side's people, 1 the second's. Values fade by themselves. */
  react(o: { cheer?: [number, number]; clap?: [number, number]; woe?: [number, number]; hold?: number }) { const h = o.hold ?? 3; for (const s of [0, 1]) { if (o.cheer) { this.want.cheer[s] = Math.max(this.want.cheer[s]!, o.cheer[s]!); this.hold[s] = Math.max(this.hold[s]!, h); } if (o.clap) { this.want.clap[s] = Math.max(this.want.clap[s]!, o.clap[s]!); this.hold[2 + s] = Math.max(this.hold[2 + s]!, h * 1.4); } if (o.woe) { this.want.woe[s] = Math.max(this.want.woe[s]!, o.woe[s]!); this.hold[4 + s] = Math.max(this.hold[4 + s]!, h); } } }
  calm() { this.want = { cheer: [0, 0], clap: [0, 0], woe: [0, 0] }; this.hold.fill(0); }
  /** People rise one after another all the way round. */
  wave() { if (this.waveT < 0) this.waveT = 0; }
  update(dt: number, cam: THREE.Camera) {
    const m = this.u.uMood!.value as THREE.Vector4, n = this.u.uMood2!.value as THREE.Vector4, w = this.want, go = (v: number, t: number, up: number, down: number) => v + (t - v) * Math.min(1, dt * (t > v ? up : down)); for (let i = 0; i < 6; i++) { this.hold[i] = this.hold[i]! - dt; if (this.hold[i]! <= 0) (i < 2 ? w.cheer : i < 4 ? w.clap : w.woe)[i % 2] = 0; }
    m.x = go(m.x, w.cheer[0]!, 5, 0.55); m.y = go(m.y, w.cheer[1]!, 5, 0.55); m.z = go(m.z, Math.max(0.03, w.clap[0]!), 4, 0.7); m.w = go(m.w, Math.max(0.03, w.clap[1]!), 4, 0.7); n.x = go(n.x, w.woe[0]!, 3, 0.6); n.y = go(n.y, w.woe[1]!, 3, 0.6); this.excited = Math.max(m.x, m.y);
    if (this.waveT >= 0) { this.waveT += dt; n.z = -Math.PI + this.waveT * 0.62; n.w = Math.min(1, this.waveT * 2) * (this.waveT > 9.6 ? Math.max(0, 1 - (this.waveT - 9.6) * 2) : 1); if (this.waveT > 10.2) { this.waveT = -1; n.w = 0; } } this.idle += dt;
    (this.u.uRight!.value as THREE.Vector3).setFromMatrixColumn(cam.matrixWorld, 0).setY(0).normalize(); const g = this.gfx, f = g.scene.fog as THREE.Fog | null, pbr = g.cfg.pbr; (this.u.uAmb!.value as THREE.Color).copy(g.hemi.color).multiplyScalar(g.hemi.intensity * (!pbr ? 0.30 : (g.world.night ?? 0) > 0.9 ? 0.24 /* the floodlights are aimed at the field, not at the stands */ : 0.62)); (this.u.uSun!.value as THREE.Color).copy(g.sun.color).multiplyScalar(g.sun.intensity * 0.235); if (f) { (this.u.fogColor!.value as THREE.Color).copy(f.color); this.u.fogNear!.value = f.near; this.u.fogFar!.value = f.far; } void this.place;
  }
  dispose() { this.g.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
