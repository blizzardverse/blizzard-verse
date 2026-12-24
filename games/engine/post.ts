/** Cinematic post stack. Only downloaded and compiled when the player is on High. */
import * as THREE from "three";
import { BlendFunction, BloomEffect, Effect, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode } from "postprocessing";
import { N8AOPostPass } from "n8ao";

export interface Grade { bloom?: number; bloomAt?: number; ao?: number; aoRadius?: number; contrast?: number; saturation?: number; vignette?: number; shadowTint?: string; lightTint?: string; aberration?: number }

const FRAG = /* glsl */ `
uniform float contrast, saturation, vig, grain, seed, aberr; uniform vec3 sh, hl;
float h12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
  vec3 c=inputColor.rgb; vec2 d=uv-.5; float r=dot(d,d);
  if(aberr>0.){ vec2 o=d*r*aberr; c.r=mix(c.r,texture2D(inputBuffer,uv+o).r,.6); c.b=mix(c.b,texture2D(inputBuffer,uv-o).b,.6); }
  c=pow(max(c,0.),vec3(.4545)); float l=dot(c,vec3(.299,.587,.114));
  c=mix(vec3(l),c,saturation);
  c=(c-.5)*contrast+.5;
  c*=mix(sh,vec3(1.),smoothstep(0.,.5,l)); c*=mix(vec3(1.),hl,smoothstep(.4,1.,l));
  c*=1.-vig*smoothstep(.1,.62,r)*.7;
  c+=(h12(uv*vec2(1733.,977.)+seed)-.5)*grain;
  outputColor=vec4(pow(max(c,0.),vec3(2.2)),inputColor.a);
}`;
class GradeEffect extends Effect {
  constructor() {
    super("GradeEffect", FRAG, { blendFunction: BlendFunction.NORMAL, uniforms: new Map<string, THREE.Uniform>([["contrast", new THREE.Uniform(1.06)], ["saturation", new THREE.Uniform(1.1)], ["vig", new THREE.Uniform(0.35)], ["grain", new THREE.Uniform(0.018)], ["seed", new THREE.Uniform(0)], ["aberr", new THREE.Uniform(0)], ["sh", new THREE.Uniform(new THREE.Vector3(1, 1, 1))], ["hl", new THREE.Uniform(new THREE.Vector3(1, 1, 1))]]) });
  }
  set(g: Grade) {
    const u = this.uniforms, v = (s?: string) => { const c = new THREE.Color(s ?? "#fff").convertLinearToSRGB(); return new THREE.Vector3(c.r, c.g, c.b); };
    u.get("contrast")!.value = g.contrast ?? 1.06; u.get("saturation")!.value = g.saturation ?? 1.1; u.get("vig")!.value = g.vignette ?? 0.35; u.get("aberr")!.value = g.aberration ?? 0; u.get("sh")!.value = v(g.shadowTint); u.get("hl")!.value = v(g.lightTint);
  }
  override update() { this.uniforms.get("seed")!.value = (performance.now() * 0.001) % 97; }
}

export class Post {
  composer: EffectComposer; private ao: any; private bloom: BloomEffect; grade = new GradeEffect();
  constructor(renderer: THREE.WebGLRenderer, public scene: THREE.Scene, public camera: THREE.Camera) {
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0, stencilBuffer: false });
    this.composer.addPass(new RenderPass(scene, camera));
    this.ao = new N8AOPostPass(scene, camera, 4, 4); const c = this.ao.configuration;
    c.aoRadius = 1.6; c.distanceFalloff = 1; c.intensity = 2.6; c.color = new THREE.Color(0x05060f); c.gammaCorrection = false; c.halfRes = true; c.depthAwareUpsampling = true; this.ao.setQualityMode("Medium");
    this.composer.addPass(this.ao);
    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.92, luminanceSmoothing: 0.18, intensity: 0.85, radius: 0.72, levels: 7 });
    /* The glow spreads whatever it is given over the whole screen. One pixel that is no number would turn the picture black, and one blinding pixel would make it flash. */
    const lum = this.bloom.luminanceMaterial, take = "vec4 texel=texture2D(inputBuffer,vUv);"; if (!lum.fragmentShader.includes(take)) throw new Error("postprocessing changed its luminance shader: look at the guard in post.ts");
    lum.fragmentShader = lum.fragmentShader.replace(take, take + "if(any(isnan(texel))||any(isinf(texel))||!(texel.r+texel.g+texel.b<1e6))texel=vec4(0.);texel=min(texel,vec4(9.));"); lum.needsUpdate = true;
    this.composer.addPass(new EffectPass(camera, this.bloom, new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL })));
    this.composer.addPass(new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.HIGH }), this.grade));
  }
  set(g: Grade) { this.grade.set(g); this.bloom.intensity = g.bloom ?? 0.85; this.bloom.luminanceMaterial.threshold = g.bloomAt ?? 0.92; this.ao.configuration.intensity = g.ao ?? 2.6; this.ao.configuration.aoRadius = g.aoRadius ?? 1.6; this.ao.enabled = (g.ao ?? 2.6) > 0; }
  resize(w: number, h: number) { this.composer.setSize(w, h, false); }
  render(dt: number) { this.composer.render(dt); }
  dispose() { this.composer.dispose(); }
}
