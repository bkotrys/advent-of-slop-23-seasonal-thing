import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { Smoke } from './smoke';
import type { Glow } from './smoke';

/** The scene, with its depth kept for all that follows. */
class Shot extends Pass {
  readonly target: THREE.WebGLRenderTarget;
  private readonly quad: FullScreenQuad;
  constructor(private readonly scene: THREE.Scene, private readonly camera: THREE.Camera, w: number, h: number, samples: number) {
    super();
    this.needsSwap = false;
    this.target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { t: { value: this.target.texture } }, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: 'varying vec2 vUv; uniform sampler2D t; void main(){ gl_FragColor = vec4(texture2D(t, vUv).rgb, 1.); }',
    }));
  }
  override setSize(w: number, h: number): void {
    if (w === this.target.width && h === this.target.height) return;
    this.target.setSize(w, h);
    // The smoke reads the depth before the scene is drawn again, and must not bring back one of the old size.
    const depth = this.target.depthTexture!;
    Object.assign(depth.image as object, { width: w, height: h });
    depth.needsUpdate = true;
  }
  override render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(read);
    this.quad.render(renderer);
  }
}

/** What the eye makes of the light: glow, grain, a soft edge, breath on cold air. */
export class Lens {
  private readonly composer: EffectComposer;
  private readonly ao: GTAOPass | null;
  private readonly bloom: UnrealBloomPass;
  private readonly final: ShaderPass;
  private readonly shot: Shot;
  private readonly smoke: Smoke;
  private readonly looked = new THREE.Vector3(0, 0, -1);

  constructor(private readonly renderer: THREE.WebGLRenderer, scene: THREE.Scene, private readonly camera: THREE.PerspectiveCamera, strong: boolean, candle: THREE.PointLight, glows: Glow[]) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType }));
    this.shot = new Shot(scene, camera, size.x, size.y, strong ? 4 : 2);
    const depth = this.shot.target.depthTexture!;
    this.composer.addPass(this.shot);
    this.smoke = new Smoke(camera, candle, glows, depth, strong ? 12 : 7);
    this.ao = strong ? new GTAOPass(scene, camera, size.x, size.y, { depthTexture: depth }) : null;
    if (this.ao) {
      this.ao.updateGtaoMaterial({ radius: 0.22, distanceExponent: 1.4, thickness: 0.6, scale: 1.25, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
      this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, radiusExponent: 1, rings: 2, samples: 12 });
      this.composer.addPass(this.ao);
    }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.15, 0.55, 1.8);
    this.composer.addPass(this.bloom);
    this.final = new ShaderPass(new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null }, uTime: { value: 0 }, uExposure: { value: 1 }, uFade: { value: 0 }, uFear: { value: 0 },
        uBreath: { value: 0 }, uAspect: { value: 1 }, uShock: { value: 0 }, uPixel: { value: new THREE.Vector2() },
        tDepth: { value: depth }, tAir: { value: this.smoke.target.texture }, uBar: { value: 0 }, uFocus: { value: 3 }, uOpen: { value: this.ao ? 1 : 0 }, uSweep: { value: new THREE.Vector2() }, uFlame: { value: new THREE.Vector4() },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: /* glsl */ `varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec2 uPixel;
        uniform float uTime, uExposure, uFade, uFear, uBreath, uAspect, uShock, uFocus, uOpen;
        uniform sampler2D tDepth, tAir; uniform float uBar; uniform vec2 uSweep; uniform vec4 uFlame;
        float far(vec2 p){ return 2.4 / (80. - texture2D(tDepth, p).r * 79.97); }
        float ring(vec2 p, float z){ float c = abs(1. / uFocus - 1. / z) * .0042;
          float f = smoothstep(1., .5, length((p - uFlame.xy) * vec2(uAspect, 1.) / uFlame.z)); return min(.012, mix(c, max(c, uFlame.w), f)); }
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
          if (abs(vUv.y - .5) > .5 - uBar) { gl_FragColor = vec4(0., 0., 0., 1.); return; }
          vec2 q = vUv - .5; float r2 = dot(q * vec2(uAspect, 1.), q * vec2(uAspect, 1.));
          float shake = uShock * .03;
          vec2 uv = .5 + q * (.965 - .035 * uFear * (1. - r2) + .02 * r2) + shake * (vec2(h(vec2(uTime, 1.)), h(vec2(uTime, 2.))) - .5);
          vec2 off = q * r2 * (.003 + .02 * uFear + .05 * uShock);
          vec3 c = vec3(texture2D(tDiffuse, uv + off).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - off).b);
          if (uOpen > .5) {
            float z = far(uv), own = ring(uv, z), a0 = 6.2831853 * h(gl_FragCoord.xy + 7.);
            vec2 sweep = uSweep * smoothstep(.7, 1.4, z);
            float reach = max(own, .0045);
            if (reach > .0012 || dot(sweep, sweep) > 1e-6) {
              vec3 sum = c; float w = 1.;
              for (int i = 0; i < 26; i++) {
                float t = (float(i) + .5) / 26., r = sqrt(t) * reach, a = float(i) * 2.39996323 + a0;
                vec2 p = uv + vec2(cos(a) / uAspect, sin(a)) * r + sweep * (fract(float(i) * .618 + a0) - .5);
                float zz = far(p), theirs = ring(p, zz);
                // A sharp thing does not bleed into a soft one behind it; a soft thing in front does.
                float k = zz < z - .05 * z ? smoothstep(r * .7, r, theirs) : smoothstep(r * .7, r * 1.02, max(own, dot(sweep, sweep) > 1e-6 ? r : 0.));
                sum += min(texture2D(tDiffuse, p).rgb, vec3(14.)) * k; w += k;
              }
              c = sum / w;
            }
          }
          float blur = smoothstep(.12, .75, r2) * (2. + 5. * uFear);
          if (blur > .1) { vec3 s = c; for (int i = 0; i < 8; i++) { float a = float(i) * .7854 + 6.28 * h(gl_FragCoord.xy); s += texture2D(tDiffuse, uv + vec2(cos(a), sin(a)) * uPixel * blur * (.5 + .5 * fract(float(i) * .618))).rgb; } c = mix(c, s / 9., .85); }
          vec3 haze = vec3(0.), glow = vec3(0.);
          { float a0 = 6.2831853 * h(gl_FragCoord.xy + 3.);
            for (int i = 0; i < 8; i++) { float a = float(i) * 2.39996323 + a0, r = sqrt((float(i) + .5) / 8.); vec2 o = vec2(cos(a), sin(a)) * r * uPixel;
              haze += texture2D(tAir, uv + o * 6.).rgb;
              // Film: strong light goes through, comes back from behind, and leaves a red edge.
              glow += max(vec3(0.), min(texture2D(tDiffuse, uv + o * 20.).rgb, vec3(9.)) - 1.1); } }
          c += haze / 8. + glow / 8. * vec3(.075, .016, .004);
          float mist = smoothstep(.55, 0., length((vUv - vec2(.5, .02 + uBreath * .2)) * vec2(1.1, 1.5))) * n(vUv * vec2(5., 4.) + vec2(uTime * .2, -uTime * .5)) * n(vUv * 11. - uTime * .3);
          c += vec3(.05, .043, .038) * mist * uBreath * (.3 + dot(c, vec3(.4)) * 2.);
          c *= uExposure;
          c *= mix(1., .3, smoothstep(.14, 1.0 - .4 * uFear, r2 * 1.25));
          c = agx(c);
          // The print: deep shadows that keep a little cold, a firm middle, warm soft highlights.
          c = mix(c, c * c * (3. - 2. * c), .5);
          c = c * vec3(1.02, 1., .97) + vec3(.004, .007, .012) * (1. - c);
          float l = dot(c, vec3(.2126, .7152, .0722));
          c = mix(vec3(l) * vec3(.92, .99, 1.1), c, .6 + .24 * smoothstep(.05, .5, l));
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
    this.smoke.target.setSize(Math.ceil((w * ratio) / 2), Math.ceil((h * ratio) / 2));
    // The wide frame of a film, where the window is wide enough for it.
    this.final.uniforms.uBar!.value = w / h > 1.45 ? Math.max(0, (1 - w / h / 2.2) / 2) : 0;
    this.final.uniforms.uPixel!.value.set(1 / (w * ratio), 1 / (h * ratio));
  }

  render(dt: number, o: { smoke: number; moon: THREE.Vector3; exposure: number; fade: number; fear: number; breath: number; shock: number; focus: number; flame: THREE.Vector3 | null }): void {
    const u = this.final.uniforms;
    u.uTime!.value = (u.uTime!.value + dt) % 1000;
    u.uExposure!.value = o.exposure;
    u.uFade!.value = o.fade;
    u.uFear!.value = o.fear;
    u.uBreath!.value = o.breath;
    u.uShock!.value = o.shock;
    u.uFocus!.value = o.focus;
    // How far the picture has slid since the last frame: a shutter stays open for half of it.
    const cam = this.camera, look = cam.getWorldDirection(new THREE.Vector3());
    const was = this.looked.clone().add(cam.position).project(cam);
    const sweep = u.uSweep!.value as THREE.Vector2;
    if (Math.abs(was.x) < 0.5 && Math.abs(was.y) < 0.5 && was.z < 1) sweep.set(was.x, was.y).multiplyScalar(0.25);
    else sweep.set(0, 0);
    this.looked.copy(look);
    const f = u.uFlame!.value as THREE.Vector4;
    if (o.flame) {
      const d = Math.max(0.2, o.flame.distanceTo(cam.position)), at = o.flame.clone().project(cam);
      f.set(at.x / 2 + 0.5, at.y / 2 + 0.5, 0.075 / d, Math.abs(1 / o.focus - 1 / d) * 0.0042);
    } else f.set(-9, -9, 1, 0);
    this.renderer.info.reset();
    // The air is a frame behind the things in it, which nobody sees and which saves drawing them twice.
    this.smoke.render(this.renderer, u.uTime!.value as number, o.smoke, o.moon);
    this.composer.render(dt);
  }
}
