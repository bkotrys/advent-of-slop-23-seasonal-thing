import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/** A light as the air sees it. */
export type Glow = { at: THREE.Vector3; color: THREE.Vector3 };

/** The air itself: thin smoke that every flame lights, with the shadows of things standing in it. */
export class Smoke {
  readonly target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private readonly m: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;

  constructor(private readonly camera: THREE.PerspectiveCamera, private readonly candle: THREE.PointLight, lights: Glow[], depth: THREE.Texture, steps: number) {
    this.m = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: {
        tDepth: { value: depth }, tCube: { value: null }, uCube: { value: 0 }, uTime: { value: 0 }, uUnproject: { value: new THREE.Matrix4() }, uWorld: { value: new THREE.Matrix4() },
        uEye: { value: new THREE.Vector3() }, uAt: { value: lights.map((l) => l.at) }, uColor: { value: lights.map((l) => l.color) }, uMoon: { value: new THREE.Vector3() }, uThick: { value: 0.01 },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: /* glsl */ `varying vec2 vUv; uniform sampler2D tDepth; uniform samplerCube tCube; uniform float uCube, uTime, uThick; uniform mat4 uUnproject, uWorld; uniform vec3 uEye, uMoon;
        uniform vec3 uAt[${lights.length}], uColor[${lights.length}];
        float h3(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
          return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }
        float thick(vec3 p){ vec3 q = p * vec3(1.5, 2.3, 1.5) + vec3(uTime * .05, -uTime * .09, uTime * .035);
          q += .8 * n3(p * 1.1 - uTime * .04); float a = n3(q) * .65 + n3(q * 2.7 + 4.) * .35; return .35 + 2.1 * smoothstep(.32, .8, a); }
        float open(vec3 d){ float far = length(d); vec3 a = abs(d); float z = .06 * 14. / (14. - textureCube(tCube, d).r * 13.94);
          return step(far * .985 - .01, z * far / max(max(a.x, a.y), a.z)); }
        // The moon through the window: is this place in its beam? The bars of the window stand in it.
        const vec3 beam = vec3(-.4838, -.5913, .6451);
        float moonlit(vec3 p){ float k = (p.z + 3.1) / beam.z; if (k < 0.) return 0.; vec2 q = (p - beam * k).xy - vec2(1.2, 1.48); float s = .012 + .02 * k;
          vec2 a = smoothstep(vec2(.46 + s), vec2(.46 - s), abs(q)), b = smoothstep(vec2(.015 - s * .4), vec2(.015 + s), abs(q - vec2(0., .07))); return a.x * a.y * b.x * b.y; }
        void main(){
          vec4 v = uUnproject * vec4(vUv * 2. - 1., texture2D(tDepth, vUv).r * 2. - 1., 1.); v.xyz /= v.w;
          float end = min(length(v.xyz), 11.); vec3 ray = normalize(mat3(uWorld) * v.xyz);
          float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
          vec3 sum = vec3(0.);
          for (int l = 0; l < ${lights.length}; l++) {
            if (uColor[l].r < .002) continue;
            // Steps are spaced by the angle seen from the flame, so most fall where its light is.
            vec3 to = uAt[l] - uEye; float mid = dot(to, ray), D = max(.05, length(to - ray * mid));
            float a = atan(-mid / D), b = atan((end - mid) / D), s = 0.;
            int n = l == 0 ? ${steps} : 4;
            for (int i = 0; i < ${steps}; i++) { if (i >= n) break;
              float t = mid + D * tan(mix(a, b, (float(i) + j) / float(n))); vec3 p = uEye + ray * t;
              s += thick(p) * smoothstep(.15, 1.6, t) * (l == 0 && uCube > .5 ? open(p - uAt[0]) : 1.); }
            sum += uColor[l] * s / float(n) * (b - a) / D;
          }
          if (uMoon.z > .001) {
            // Only the part of the ray that is in the room.
            float far = min(end, 7.), s = 0.;
            for (int i = 0; i < 14; i++) { vec3 p = uEye + ray * far * (float(i) + j) / 14.; s += moonlit(p) * thick(p); }
            sum += uMoon * s * far / 14.;
          }
          gl_FragColor = vec4(sum * uThick, 1.); }`,
    });
    this.quad = new FullScreenQuad(this.m);
  }

  render(renderer: THREE.WebGLRenderer, time: number, thick: number, moon: THREE.Vector3): void {
    const u = this.m.uniforms, map = this.candle.shadow.map as THREE.WebGLCubeRenderTarget | null;
    u.tCube!.value = map?.depthTexture ?? null;
    u.uCube!.value = map?.depthTexture ? 1 : 0;
    u.uTime!.value = time;
    u.uThick!.value = thick;
    u.uUnproject!.value.copy(this.camera.projectionMatrixInverse);
    u.uWorld!.value.copy(this.camera.matrixWorld);
    u.uEye!.value.setFromMatrixPosition(this.camera.matrixWorld);
    u.uMoon!.value.copy(moon);
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
  }
}
