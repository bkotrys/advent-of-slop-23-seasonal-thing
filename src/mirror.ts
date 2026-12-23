import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import wasmBinary from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url';
import wasmLoader from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url';
import type { Figure } from './figures';

const shader = {
  name: 'Mirror',
  uniforms: {
    color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
    tVideo: { value: null }, tMask: { value: null }, tGhost: { value: null },
    uYou: { value: 0 }, uGhost: { value: 0 }, uFront: { value: 0 }, uCover: { value: new THREE.Vector2(1, 1) },
    uPower: { value: 1 }, uTime: { value: 0 }, uCrack: { value: 0 }, uFog: { value: 0 },
  },
  vertexShader: /* glsl */ `uniform mat4 textureMatrix; varying vec4 vR; varying vec2 vUv;
    void main(){ vUv = uv; vR = textureMatrix * vec4(position, 1.); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  fragmentShader: /* glsl */ `uniform sampler2D tDiffuse, tVideo, tMask, tGhost; uniform float uYou, uGhost, uFront, uPower, uTime, uCrack, uFog; uniform vec2 uCover;
    varying vec4 vR; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
    float crack(vec2 p, out vec2 push){ push = vec2(0.); vec2 q = p - vec2(.52, .62); float a = atan(q.y, q.x), r = length(q) + 1e-4; float d = 1.;
      for (int i = 0; i < 13; i++) { float k = float(i) * .483 - 3.14 + h(vec2(float(i), 3.)) * .3; float w = (n(vec2(r * 9., float(i) * 7.)) - .5) * .32;
        float e = abs(a - k - w) * r; d = min(d, e); push += step(k + w, a) * (vec2(h(vec2(float(i), 1.)), h(vec2(float(i), 2.))) - .5); }
      for (int i = 1; i < 4; i++) { float rr = float(i) * .13 + .06 * n(vec2(a * 3., float(i))); d = min(d, abs(r - rr) * 1.6 + step(.55, n(vec2(a * 4., float(i) * 9.)))); }
      return smoothstep(.0035, .0005, d) * uCrack; }
    void main(){
      vec2 push; float cr = crack(vUv, push);
      vec2 bend = push * .025 * uCrack;
      vec3 c = texture2DProj(tDiffuse, vR + vec4(bend * vR.w, 0., 0.)).rgb * vec3(.82, .8, .74);
      vec2 p = vUv + bend;
      vec2 v = vec2(1. - ((p.x - .5) * uCover.x + .5), (p.y - .5) * uCover.y + .5);
      float you = texture2D(tMask, vec2(v.x, 1. - v.y)).r;
      vec3 cam = pow(texture2D(tVideo, v).rgb, vec3(2.2));
      float l = dot(cam, vec3(.3, .6, .1));
      cam = mix(vec3(l), cam, .55) * vec3(1.15, .66, .34);
      float pool = exp(-dot((p - vec2(.5, .42)) * vec2(1.5, 1.25), (p - vec2(.5, .42)) * vec2(1.5, 1.25)) * 3.4);
      vec3 near = cam * (.05 + .62 * pool), far = cam * .1 * pool * vec3(.75, .8, 1.);
      vec3 room = mix(far, near, smoothstep(.25, .75, you)) * uPower;
      c = mix(c, room, uYou);
      vec4 g = texture2D(tGhost, vec2(p.x, p.y));
      float cover = mix(1. - smoothstep(.3, .7, you) * uYou, 1., uFront);
      c = mix(c, g.rgb, g.a * cover * uGhost);
      float spots = smoothstep(.62, .85, n(p * 7.) * .6 + n(p * 23.) * .4 + pow(length((p - .5) * vec2(1.2, 1.)) * 1.35, 4.) * .5);
      c = mix(c, vec3(.012, .01, .008), spots * .75);
      float mist = uFog * smoothstep(.55, .1, length(p - vec2(.5, .45)) + .12 * n(p * 9.));
      c = mix(c, vec3(.05, .04, .034) * (.4 + uPower), mist * .8);
      c = mix(c, vec3(.16, .12, .09) * uPower + .004, cr);
      gl_FragColor = vec4(c, 1.); }`,
};

type Segmenter = { segmentForVideo: (v: HTMLVideoElement, t: number, cb: (r: { confidenceMasks?: { width: number; height: number; getAsFloat32Array: () => Float32Array }[] }) => void) => void };

/** The old mirror. It shows the room without you; with the camera, it shows you in your own room. */
export class Mirror {
  readonly glass: Reflector;
  private readonly u: Record<string, THREE.IUniform>;
  private readonly ghostScene = new THREE.Scene();
  private readonly ghostCamera = new THREE.PerspectiveCamera(30, 0.62, 0.05, 20);
  private readonly ghostTarget = new THREE.WebGLRenderTarget(512, 826, { type: THREE.HalfFloatType, samples: 4 });
  private readonly ghostLight = new THREE.PointLight(0xff8a40, 1, 0, 2);
  private readonly video = document.createElement('video');
  private segmenter: Segmenter | null = null;
  private last = 0;
  private stream: MediaStream | null = null;
  ghost: Figure | null = null;
  active = false;
  you = 0;

  constructor(size: number) {
    // The glass of the frame: straight below, an arch above.
    const w = 0.33, s = new THREE.Shape();
    s.moveTo(-w, -0.62);
    s.lineTo(w, -0.62);
    s.lineTo(w, 0.2);
    s.absarc(0, 0.2, w, 0, Math.PI, false);
    s.lineTo(-w, -0.62);
    const g = new THREE.ShapeGeometry(s, 40);
    const p = g.getAttribute('position'), uv = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / (2 * w) + 0.5, (p.getY(i) + 0.62) / 1.15);
    this.glass = new Reflector(g, { shader, textureWidth: size, textureHeight: size, multisample: 4, clipBias: 0.003 });
    this.u = (this.glass.material as THREE.ShaderMaterial).uniforms;
    this.u.tGhost!.value = this.ghostTarget.texture;
    this.ghostScene.add(this.ghostLight);
    this.ghostScene.add(new THREE.HemisphereLight(0x33405c, 0x0a0604, 0.25));
    this.ghostLight.position.set(0.5, -0.1, -0.35);
    this.video.playsInline = true;
    this.video.muted = true;
  }

  setGhost(f: Figure): void {
    this.ghost = f;
    this.ghostScene.add(f.root);
  }

  private visit = 0;
  /** Asks for the camera. False when there is none, the visitor says no, or says yes when the mirror is already behind them. */
  async open(answered: () => void = () => {}): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia) return false;
    const visit = ++this.visit;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } }, audio: false });
      if (visit !== this.visit) { stream.getTracks().forEach((t) => t.stop()); return false; }
      this.stream = stream;
    } catch (reason) {
      console.info('The mirror stays empty:', reason);
      return false;
    } finally {
      answered();
    }
    this.video.srcObject = this.stream;
    try { await this.video.play(); } catch (reason) { console.info('The mirror was left:', reason); return false; }
    if (visit !== this.visit) return false;
    const picture = new THREE.VideoTexture(this.video);
    this.u.tVideo!.value = picture;
    const a = this.video.videoWidth / this.video.videoHeight, m = 0.66 / 1.15;
    this.u.uCover!.value.set(a > m ? m / a : 1, a > m ? 1 : a / m);
    try {
      const { ImageSegmenter } = await import('@mediapipe/tasks-vision');
      this.segmenter = (await ImageSegmenter.createFromOptions(
        { wasmLoaderPath: wasmLoader, wasmBinaryPath: wasmBinary },
        { baseOptions: { modelAssetPath: './a/selfie_segmenter.tflite', delegate: 'GPU' }, runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false },
      )) as unknown as Segmenter;
    } catch (reason) {
      // Without it the figure stands in front of the visitor instead of behind.
      console.warn('No segmentation:', reason);
    }
    return true;
  }

  /** The reflection stops following. */
  freeze(on: boolean): void {
    if (on) this.video.pause();
    else if (this.stream) void this.video.play();
  }

  close(): void {
    this.visit++;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.you = 0;
    this.u.uYou!.value = 0;
  }

  set(o: Partial<Record<'ghost' | 'front' | 'crack' | 'fog', number>>): void {
    if (o.ghost !== undefined) this.u.uGhost!.value = o.ghost;
    if (o.front !== undefined) this.u.uFront!.value = o.front;
    if (o.crack !== undefined) this.u.uCrack!.value = o.crack;
    if (o.fog !== undefined) this.u.uFog!.value = o.fog;
  }

  update(renderer: THREE.WebGLRenderer, dt: number, time: number, power: number): void {
    this.u.uTime!.value = time;
    this.u.uPower!.value = power;
    if (!this.active) return;
    this.u.uYou!.value += (this.you - this.u.uYou!.value) * Math.min(1, dt * 1.2);
    if (this.segmenter && this.stream && !this.video.paused && this.video.readyState >= 2 && time - this.last > 0.06) {
      this.last = time;
      this.segmenter.segmentForVideo(this.video, performance.now(), (r) => {
        const mask = r.confidenceMasks?.[0];
        if (!mask) return;
        const f = mask.getAsFloat32Array();
        let t = this.u.tMask!.value as THREE.DataTexture | null;
        if (!t || t.image.width !== mask.width) {
          t = new THREE.DataTexture(new Uint8Array(f.length), mask.width, mask.height, THREE.RedFormat);
          t.minFilter = t.magFilter = THREE.LinearFilter;
          t.unpackAlignment = 1;
          this.u.tMask!.value = t;
        }
        const d = t.image.data as Uint8Array;
        for (let i = 0; i < f.length; i++) d[i] = f[i]! * 255;
        t.needsUpdate = true;
      });
    }
    if (this.ghost && this.u.uGhost!.value > 0) {
      const g = this.ghost.root.position;
      this.ghostLight.position.set(g.x * 0.4 + 0.45, -0.25, g.z + 0.95);
      this.ghostLight.intensity = 0.85 * power;
      for (const b of this.ghost.balls) b.lookAt(0, 0, 0);
      const old = renderer.getRenderTarget();
      renderer.setRenderTarget(this.ghostTarget);
      renderer.setClearColor(0, 0);
      renderer.clear();
      renderer.render(this.ghostScene, this.ghostCamera);
      renderer.setRenderTarget(old);
    }
  }
}
