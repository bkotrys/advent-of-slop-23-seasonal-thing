import * as THREE from 'three';
import { limbs } from './body';
import type { Body } from './body';
import { air } from './sdf';

// Hair, wool, straw and hay: one ribbon drawn many thousand times, each bent, tufted, blown and lit on the graphics card.

type Rgb = [number, number, number];
export type Coat = {
  count: number; length: number; width: number;
  /** How far it hangs, how far it lies along the surface, how strongly it gathers in tufts, how much it curls: 0 to 1. */
  fall: number; lie?: number; /** How far it stands off the surface. */ out?: number; tuft?: number; curl?: number;
  colors: [Rgb, Rgb]; /** Markings: how much lighter or darker it is at a place. */ tone?: (x: number, y: number, z: number) => number; keep?: (x: number, y: number, z: number) => boolean;
  loose?: number; cast?: boolean; rough?: number;
  /** Strewn on the ground, each its own way. */
  strewn?: boolean;
  /** The body it grows on, when that bends. */
  body?: Body;
};

const ribbon = (parts: number): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry(), p: number[] = [], n: number[] = [], i: number[] = [];
  for (let s = 0; s <= parts; s++) for (const q of [-1, 1]) { p.push(q, s / parts, 0); n.push(0, 0, 1); }
  for (let s = 0; s < parts; s++) { const a = s * 2; i.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setIndex(i);
  return g;
};

const cell = (x: number, y: number, z: number, k: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + k * 53.3) * 43758.5453;
  return s - Math.floor(s) - 0.5;
};

const grown = new Map<string, THREE.InstancedBufferGeometry>();
/** Plants the strands evenly over the triangles of a surface. */
const plant = (from: THREE.BufferGeometry, o: Coat): THREE.InstancedBufferGeometry => {
  const P = from.getAttribute('position'), N = from.getAttribute('normal'), index = from.index;
  const root: number[] = [], normal: number[] = [], dir: number[] = [], tuft: number[] = [], seed: number[] = [], color: number[] = [];
  const at = new THREE.Vector3(), out = new THREE.Vector3(), way = new THREE.Vector3(), v = new THREE.Vector3();
  const size = o.length * 0.32 + 0.004;
  for (let k = 0; k < o.count; k++) {
    if (index) {
      const t = Math.floor((Math.random() * index.count) / 3) * 3;
      let a = Math.random(), b = Math.random();
      if (a + b > 1) { a = 1 - a; b = 1 - b; }
      at.set(0, 0, 0); out.set(0, 0, 0);
      [1 - a - b, a, b].forEach((w, j) => {
        const q = index.getX(t + j);
        at.addScaledVector(v.fromBufferAttribute(P, q), w);
        out.addScaledVector(v.fromBufferAttribute(N, q), w);
      });
    } else {
      const q = Math.floor(Math.random() * P.count);
      at.fromBufferAttribute(P, q); out.fromBufferAttribute(N, q);
    }
    if (o.keep && !o.keep(at.x, at.y, at.z)) continue;
    out.normalize();
    // Combed down along the surface, and a little out of line.
    way.set(0, -1, 0).addScaledVector(out, out.y).multiplyScalar(o.lie ?? 0.45).addScaledVector(out, o.out ?? 1);
    const stray = 0.55 * Math.min(1, 0.3 + (o.out ?? 1));
    way.x += (Math.random() - 0.5) * stray; way.y += (Math.random() - 0.5) * stray; way.z += (Math.random() - 0.5) * stray;
    if (o.strewn) { const a = Math.random() * 6.283; way.set(Math.cos(a), 0.05 + 0.4 * Math.random() ** 3, Math.sin(a)); }
    way.normalize();
    // The tuft it belongs to: a point near it that its neighbours lean to as well.
    const cx = Math.floor(at.x / size), cy = Math.floor(at.y / size), cz = Math.floor(at.z / size);
    v.set((cx + 0.5 + 0.7 * cell(cx, cy, cz, 1)) * size - at.x, (cy + 0.5 + 0.7 * cell(cx, cy, cz, 2)) * size - at.y, (cz + 0.5 + 0.7 * cell(cx, cy, cz, 3)) * size - at.z);
    v.addScaledVector(out, -v.dot(out)).multiplyScalar(o.tuft ?? 0.6);
    const kin = cell(cx, cy, cz, 4) + 0.5, own = Math.random(), tone = kin * 0.6 + own * 0.4;
    root.push(at.x, at.y, at.z);
    normal.push(out.x * 127, out.y * 127, out.z * 127, 0);
    dir.push(way.x * 127, way.y * 127, way.z * 127, 0);
    tuft.push(v.x, v.y, v.z);
    seed.push(o.length * (0.5 + 0.35 * kin + 0.4 * own), o.width * (0.55 + Math.random() * 0.7), own);
    const mark = o.tone?.(at.x, at.y, at.z) ?? 1;
    for (let c = 0; c < 3; c++) color.push((o.colors[0][c]! + (o.colors[1][c]! - o.colors[0][c]!) * tone) * mark);
  }
  const g = new THREE.InstancedBufferGeometry();
  const base = ribbon(o.length > 0.05 ? 6 : 3);
  g.index = base.index;
  g.setAttribute('position', base.getAttribute('position'));
  g.setAttribute('normal', base.getAttribute('normal'));
  g.setAttribute('iRoot', new THREE.InstancedBufferAttribute(new Float32Array(root), 3));
  g.setAttribute('iNormal', new THREE.InstancedBufferAttribute(new Int8Array(normal), 4, true));
  g.setAttribute('iDir', new THREE.InstancedBufferAttribute(new Int8Array(dir), 4, true));
  g.setAttribute('iTuft', new THREE.InstancedBufferAttribute(new Float32Array(tuft), 3));
  g.setAttribute('iSeed', new THREE.InstancedBufferAttribute(new Float32Array(seed), 3));
  g.setAttribute('color', new THREE.InstancedBufferAttribute(new Float32Array(color), 3));
  g.instanceCount = g.userData.all = root.length / 3;
  from.computeBoundingSphere();
  g.boundingSphere = from.boundingSphere!.clone();
  g.boundingSphere.radius += o.length;
  return g;
};

const head = /* glsl */ `#include <common>
  attribute vec3 iRoot, iTuft, iSeed; attribute vec4 iNormal, iDir;
  uniform float uLife, uGale, uFall, uCurl, uLoose;
  varying vec3 vAlong; varying vec2 vHair;
  vec3 hairAt(float u, vec3 blow){
    float s = iSeed.z * 6.2831853;
    vec3 p = iRoot + iDir.xyz * iSeed.x * u + iTuft * u * u + blow * u;
    p.y -= uFall * iSeed.x * u * u;
    return p + uCurl * iSeed.x * u * .16 * vec3(sin(u * 10. + s), .5 * sin(u * 7. + s * 2.), cos(u * 10. + s)); }`;
const bend = /* glsl */ `
  float ph = modelMatrix[3].x * 3.1 + modelMatrix[3].z * 2.3;
  vec3 blow = iSeed.x * vec3(
    .07 * sin(uLife * 1.7 + iRoot.y * 6. + ph) + uGale * (.55 * sin(uLife * 5.1 + iRoot.y * 5. + iRoot.x * 7.) + .35 * sin(uLife * 11. + iSeed.z * 9.) - .25),
    .04 * sin(uLife * 2.3 + iSeed.z * 20.),
    .06 * cos(uLife * 1.3 + iRoot.y * 5. + ph) + uGale * .45 * sin(uLife * 6.7 + iRoot.x * 9. + iSeed.z * 5.));
  if (uLoose > 0.) {
    float y = iRoot.y, low = clamp(1. - y / 1.25, 0., 1.), chest = exp(-pow((y - 1.18) / .3, 2.));
    blow *= 1.;
    vec3 body = iNormal.xyz * chest * .006 * sin(uLife * 1.45 + ph);
    float wave = sin(uLife * 1.1 + y * 2.6 + ph) + .5 * sin(uLife * 2.7 + y * 5. + iRoot.x * 6. + ph * 2.);
    float gale = uGale * (sin(uLife * 5.3 + y * 7. + iRoot.x * 9.) + .6 * sin(uLife * 9.1 + iRoot.z * 14.));
    body.xz += vec2(wave + gale * 1.6, .6 * cos(uLife * .9 + y * 3. + ph) + gale) * low * uLoose;
    transformed = body;
  } else transformed = vec3(0.);
  vHair = position.xy;
  vec3 rootAt = iRoot + transformed;
  mat3 rootTurn = carried(rootAt);
  transformed = rootAt + rootTurn * (hairAt(position.y, blow) - iRoot);
  vec3 along = rootTurn * (hairAt(position.y + .06, blow) - hairAt(position.y - .06, blow));`;
// Always as wide as the eye sees it, and never thinner than a pixel can hold.
const widen = /* glsl */ `#include <project_vertex>
  vAlong = normalize((modelViewMatrix * vec4(along, 0.)).xyz);
  { float w = max(iSeed.y * (1. - .85 * position.y * position.y), -mvPosition.z * .00042);
    mvPosition.xyz += normalize(cross(vAlong, normalize(-mvPosition.xyz)) + 1e-5) * w * position.x;
    gl_Position = projectionMatrix * mvPosition; }`;

export const strands = (key: string, from: THREE.BufferGeometry, o: Coat): THREE.Mesh => {
  let g = key ? grown.get(key) : undefined;
  if (!g) {
    g = plant(from, o);
    if (key) grown.set(key, g);
  }
  const uniforms = { ...air, ...o.body?.uniforms, uFall: { value: o.fall }, uCurl: { value: o.curl ?? 0.4 }, uLoose: { value: o.loose ?? 0 } };
  const shape = (shader: { uniforms: Record<string, THREE.IUniform>; vertexShader: string }): void => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `${head}\n${o.body ? `${limbs}\nmat3 carried(inout vec3 p){ return limbs(p); }` : 'mat3 carried(inout vec3 p){ return mat3(1.); }'}`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 skinAt = iRoot; objectNormal = carried(skinAt) * iNormal.xyz;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${bend}`)
      .replace('#include <project_vertex>', widen);
  };
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: o.rough ?? 0.5, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shape(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAlong; varying vec2 vHair;')
      // Dark at the root, where the others stand in the way.
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(.16, 1.25, smoothstep(0., .85, vHair.y));')
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        { vec3 T = normalize(vAlong), V = normalize(vViewPosition), B = normalize(cross(T, V) + 1e-5), F = normalize(cross(B, T));
          normal = normalize(normalize(vNormal) * 1.1 + F * .7 + B * vHair.x * .75); nonPerturbedNormal = normal; }`);
  };
  m.defines = { ...m.defines, HAIR: '' };
  m.customProgramCacheKey = () => (o.body ? 'hair-body' : 'hair');
  const made = new THREE.Mesh(g, m);
  made.name = 'hair';
  made.frustumCulled = !o.body;
  made.receiveShadow = true;
  made.castShadow = Boolean(o.cast);
  if (o.cast) {
    const d = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    d.onBeforeCompile = shape;
    d.customProgramCacheKey = () => (o.body ? 'hair-body-depth' : 'hair-depth');
    made.customDepthMaterial = made.customDistanceMaterial = d;
  }
  // Fewer of them from further off, and in shadows.
  const all = g.userData.all as number, place = new THREE.Vector3(), near = o.length > 0.05 ? 3 : 1.3;
  made.onBeforeRender = (_r, _s, camera) => {
    const d = place.setFromMatrixPosition(made.matrixWorld).distanceTo(new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld));
    (made.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.ceil(all * Math.min(1, Math.max(0.12, near / d)));
  };
  made.onBeforeShadow = () => { (made.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.ceil(all * 0.3); };
  return made;
};
