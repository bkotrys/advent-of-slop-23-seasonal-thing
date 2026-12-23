import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/** What the eye makes of the light: glow, grain, a soft edge, breath on cold air. */
export class Lens {
  private readonly composer: EffectComposer;
  private readonly ao: GTAOPass | null;
  private readonly bloom: UnrealBloomPass;
  private readonly final: ShaderPass;

  constructor(private readonly renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, strong: boolean) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: strong ? 4 : 2 }));
    this.composer.addPass(new RenderPass(scene, camera));
    this.ao = strong ? new GTAOPass(scene, camera, size.x, size.y) : null;
    if (this.ao) {
      this.ao.updateGtaoMaterial({ radius: 0.22, distanceExponent: 1.4, thickness: 0.6, scale: 1.25, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
      this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, radiusExponent: 1, rings: 2, samples: 12 });
      this.composer.addPass(this.ao);
    }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.24, 0.6, 1.6);
    this.composer.addPass(this.bloom);
    this.final = new ShaderPass(new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null }, uTime: { value: 0 }, uExposure: { value: 1 }, uFade: { value: 0 }, uFear: { value: 0 },
        uBreath: { value: 0 }, uAspect: { value: 1 }, uShock: { value: 0 }, uPixel: { value: new THREE.Vector2() },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: /* glsl */ `varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec2 uPixel;
        uniform float uTime, uExposure, uFade, uFear, uBreath, uAspect, uShock;
        float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        vec3 agx(vec3 c){
          mat3 a = mat3(.842479, .0423282, .0423756, .0784336, .878468, .0784336, .0792237, .0791661, .879142);
          c = clamp((log2(max(a * c, 1e-10)) + 12.47393) / 16.5, 0., 1.);
          vec3 x2 = c * c, x4 = x2 * x2;
          c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + .4298 * x2 + .1191 * c - .00232;
          float l = dot(c, vec3(.2126, .7152, .0722));
          c = mix(vec3(l), pow(max(c, 0.), vec3(1.12)), .98);
          mat3 b = mat3(1.19688, -.0528969, -.0529716, -.0980209, 1.1519, -.0980434, -.0990297, -.0989612, 1.15107);
          return max(b * c, 0.); }
        void main(){
          vec2 q = vUv - .5; float r2 = dot(q * vec2(uAspect, 1.), q * vec2(uAspect, 1.));
          float shake = uShock * .03;
          vec2 uv = .5 + q * (.965 - .035 * uFear * (1. - r2) + .02 * r2) + shake * (vec2(h(vec2(uTime, 1.)), h(vec2(uTime, 2.))) - .5);
          vec2 off = q * r2 * (.006 + .02 * uFear + .05 * uShock);
          vec3 c = vec3(texture2D(tDiffuse, uv + off).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - off).b);
          float blur = smoothstep(.12, .75, r2) * (2. + 5. * uFear);
          if (blur > .1) { vec3 s = c; for (int i = 0; i < 8; i++) { float a = float(i) * .7854 + 6.28 * h(gl_FragCoord.xy); s += texture2D(tDiffuse, uv + vec2(cos(a), sin(a)) * uPixel * blur * (.5 + .5 * fract(float(i) * .618))).rgb; } c = mix(c, s / 9., .85); }
          float mist = smoothstep(.55, 0., length((vUv - vec2(.5, .02 + uBreath * .2)) * vec2(1.1, 1.5))) * n(vUv * vec2(5., 4.) + vec2(uTime * .2, -uTime * .5)) * n(vUv * 11. - uTime * .3);
          c += vec3(.05, .043, .038) * mist * uBreath * (.3 + dot(c, vec3(.4)) * 2.);
          c *= uExposure;
          c *= mix(1., .3, smoothstep(.14, 1.0 - .4 * uFear, r2 * 1.25));
          c = agx(c);
          float l = dot(c, vec3(.2126, .7152, .0722));
          c = mix(vec3(l) * vec3(.93, .98, 1.08), c, .82);
          float g = h(gl_FragCoord.xy + fract(uTime * 7.13) * 911.) + h(gl_FragCoord.xy * .5 + fract(uTime * 3.7) * 577.) - 1.;
          c += g * (.028 + .05 * (1. - smoothstep(0., .35, l))) * (.35 + l * 2.2);
          gl_FragColor = vec4(clamp(c * (1. - uFade), 0., 1.), 1.); }`,
    }));
    this.composer.addPass(this.final);
  }

  resize(w: number, h: number, ratio: number): void {
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.final.uniforms.uAspect!.value = w / h;
    this.final.uniforms.uPixel!.value.set(1 / (w * ratio), 1 / (h * ratio));
  }

  render(dt: number, o: { exposure: number; fade: number; fear: number; breath: number; shock: number }): void {
    const u = this.final.uniforms;
    u.uTime!.value = (u.uTime!.value + dt) % 1000;
    u.uExposure!.value = o.exposure;
    u.uFade!.value = o.fade;
    u.uFear!.value = o.fear;
    u.uBreath!.value = o.breath;
    u.uShock!.value = o.shock;
    this.renderer.info.reset();
    this.composer.render(dt);
  }
}
