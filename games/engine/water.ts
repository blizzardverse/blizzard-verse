import * as THREE from "three";
import { U, type World } from "./gfx";
/** Open water: moving noise for waves, sky reflection by angle, sun glitter and fog. One plane, one draw call. */
export interface Water { mesh: THREE.Mesh; set(k: "deep" | "shallow", c: string): void; sync(w: World): void }
export function makeWater(o: { deep: string; shallow: string; size?: number; scale?: number; foam?: number; low?: boolean; /** Bends with the horizon: the number of strips the sheet is cut into. */ bend?: number }): Water {
  const c = (v: string) => ({ value: new THREE.Color(v) });
  const u = { t: U.time, n: U.noise, deep: c(o.deep), shal: c(o.shallow), top: c("#4488cc"), mid: c("#aaccee"), sunC: c("#ffffff"), sunD: U.sunDir, fogC: c("#aaccee"), fog: { value: new THREE.Vector2(60, 200) }, k: { value: o.scale ?? 1 }, foam: { value: o.foam ?? 0.5 }, curve: o.bend ? U.curve : { value: new THREE.Vector2() }, mist: U.mist, mistC: U.mistC };
  const m = new THREE.ShaderMaterial({ uniforms: u,
    vertexShader: "uniform vec2 curve; varying vec3 w; void main(){ vec4 q=modelMatrix*vec4(position,1.); w=q.xyz; q=viewMatrix*q; q.xy+=curve*q.z*q.z; gl_Position=projectionMatrix*q; }",
    fragmentShader: `varying vec3 w; uniform float t,k,foam; uniform sampler2D n; uniform vec3 deep,shal,top,mid,sunC,sunD,fogC; uniform vec2 fog; uniform vec3 mist, mistC;
void main(){ vec3 e=cameraPosition-w; float d=length(e); vec3 V=e/d; vec2 p=w.xz*k;
vec2 a=texture2D(n,p*.031+vec2(t*.011,t*.008)).rg-.5, b=texture2D(n,p*.083-vec2(t*.016,-t*.012)).gr-.5, c=texture2D(n,p*.21+vec2(-t*.02,t*.027)).rg-.5;
float near=smoothstep(150.,6.,d); vec2 g=(a*1.1+b*.95+c*.55)*near; vec3 N=normalize(vec3(g.x*1.7,1.,g.y*1.7)); float f=pow(1.-max(dot(N,V),0.),4.)*.8+.05; vec3 R=reflect(-V,N); vec3 sky=mix(mid,top,clamp(R.y*1.1,0.,1.));
float h=a.x+b.y*.7+c.x*.3; vec3 col=mix(mix(deep,shal,clamp(.45+h*1.5,0.,1.)),sky,f); col+=sunC*(pow(max(dot(R,sunD),0.),260.)*2.6+pow(max(dot(R,sunD),0.),28.)*.1);
float cr=texture2D(n,p*.06+a*.25+t*.006).a; col=mix(col,vec3(1.),smoothstep(.93,.985,cr)*foam*.55*near);
col=mix(col,fogC,smoothstep(fog.x,fog.y,d)); if(mist.x>0.) col=mix(col,mistC,clamp(mist.x*exp(-max(w.y-mist.z,0.)*mist.y)*(1.-exp(-d*.05))*(.25+1.35*texture2D(n,w.xz*.019+vec2(t*.0052,t*.0031)).a),0.,.94)); gl_FragColor=vec4(col,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` });
  const s = o.size ?? 420, mesh = new THREE.Mesh(new THREE.PlaneGeometry(s, s, o.bend ?? 1, o.bend ?? 1).rotateX(-Math.PI / 2), m); mesh.frustumCulled = false;
  return { mesh, set(k, v) { (k === "deep" ? u.deep : u.shal).value.set(v); }, sync(w) { u.top.value.set(w.top); u.mid.value.set(w.mid); u.sunC.value.set(w.sun?.color ?? "#ffffff"); u.fogC.value.set(w.fog?.color ?? w.mid); if (w.fog) u.fog.value.set(w.fog.near, w.fog.far); } };
}
