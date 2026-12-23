import * as THREE from 'three';
import { limbs } from './body';
import type { Body } from './body';

// Sculpting by signed distance: a shape is a function that says how far a point is from its surface.
// `sculpt` turns one into a mesh (surface nets), with the hollows darkened from the same function.

export type Sdf = (x: number, y: number, z: number) => number;
export type Paint = (x: number, y: number, z: number) => [number, number, number];

export const smin = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const smax = (a: number, b: number, k: number): number => -smin(-a, -b, k);

export const ball = (x: number, y: number, z: number, cx: number, cy: number, cz: number, r: number): number =>
  Math.hypot(x - cx, y - cy, z - cz) - r;

export const egg = (
  x: number, y: number, z: number,
  cx: number, cy: number, cz: number,
  rx: number, ry: number, rz: number,
): number => {
  const px = x - cx, py = y - cy, pz = z - cz;
  const k0 = Math.hypot(px / rx, py / ry, pz / rz);
  const k1 = Math.hypot(px / (rx * rx), py / (ry * ry), pz / (rz * rz));
  return k1 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
};

/** A rod between two points, its radius going from ra to rb. */
export const rod = (
  x: number, y: number, z: number,
  ax: number, ay: number, az: number, ra: number,
  bx: number, by: number, bz: number, rb: number,
): number => {
  const vx = bx - ax, vy = by - ay, vz = bz - az;
  const px = x - ax, py = y - ay, pz = z - az;
  const t = Math.min(1, Math.max(0, (px * vx + py * vy + pz * vz) / (vx * vx + vy * vy + vz * vz)));
  return Math.hypot(px - vx * t, py - vy * t, pz - vz * t) - (ra + (rb - ra) * t);
};

const hash = (x: number, y: number, z: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

/** Smooth value noise, -1 to 1. */
export const noise = (x: number, y: number, z: number): number => {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
  const face = (dz: number): number =>
    mix(
      mix(hash(xi, yi, zi + dz), hash(xi + 1, yi, zi + dz), u),
      mix(hash(xi, yi + 1, zi + dz), hash(xi + 1, yi + 1, zi + dz), u),
      v,
    );
  return mix(face(0), face(1), w) * 2 - 1;
};

/** Shapes take many seconds to make, so `pnpm bake` makes them and the page plays them back by name and order. */
export type Shape = { position: Float32Array; normal: Float32Array; color: Float32Array; index: Uint32Array; /** How much each point belongs to the left and to the right sleeve. */ arm?: Float32Array };
export const tape = { name: '', count: 0, shapes: new Map<string, Shape>(), recording: false };
/** Fills the tape from the file that `pnpm bake` wrote. */
export const recall = async (address: string): Promise<void> => {
  const packed = (await fetch(address)).body;
  if (!packed) throw new Error(`Nothing at ${address}`);
  const data = await new Response(packed.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const length = new DataView(data).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length))) as Record<string, { n: number; i: number; min: number[]; size: number[]; arm?: boolean }>;
  let at = 4 + length;
  const take = (bytes: number): ArrayBuffer => data.slice(at, (at += bytes));
  for (const [name, { n, i, min, size, arm }] of Object.entries(head)) {
    const p = new Uint16Array(take(n * 6)), q = new Int8Array(take(n * 3)), c = new Uint8Array(take(n * 3)), d = new Int32Array(take(i * 4));
    const position = new Float32Array(n * 3), normal = new Float32Array(n * 3), color = new Float32Array(n * 3), index = new Uint32Array(i);
    for (let k = 0; k < n * 3; k++) {
      position[k] = min[k % 3]! + (p[k]! / 65535) * size[k % 3]!;
      normal[k] = q[k]! / 127;
      color[k] = (c[k]! / 255) ** 2;
    }
    for (let k = 0, v = 0; k < i; k++) index[k] = v += d[k]!;
    tape.shapes.set(name, { position, normal, color, index, ...(arm && { arm: Float32Array.from(new Uint8Array(take(n * 2)), (v) => v / 255) }) });
  }
};
export const taped = (make: () => THREE.BufferGeometry): THREE.BufferGeometry => {
  if (!tape.name) return make();
  const key = `${tape.name}:${tape.count++}`;
  const known = tape.recording ? undefined : tape.shapes.get(key);
  if (known) {
    const g = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'color'] as const) g.setAttribute(name, new THREE.BufferAttribute(known[name], 3));
    if (known.arm) g.setAttribute('arm', new THREE.BufferAttribute(known.arm, 2));
    g.setIndex(new THREE.BufferAttribute(known.index, 1));
    return g;
  }
  const g = make();
  if (tape.recording) {
    const part = (name: string): Float32Array => new Float32Array(g.getAttribute(name).array);
    tape.shapes.set(key, { position: part('position'), normal: part('normal'), color: part('color'), index: new Uint32Array(g.index!.array), ...(g.hasAttribute('arm') && { arm: part('arm') }) });
  }
  return g;
};
export const named = <T>(name: string, make: () => T): T => {
  const { name: before, count } = tape;
  Object.assign(tape, { name, count: 0 });
  const made = make();
  Object.assign(tape, { name: before, count });
  return made;
};

export const sculpt = (...a: Parameters<typeof carve>): THREE.BufferGeometry => taped(() => carve(...a));

export const carve = (
  f: Sdf,
  min: [number, number, number],
  max: [number, number, number],
  cell: number,
  paint: Paint,
  hollow = 0.05,
): THREE.BufferGeometry => {
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1;
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1;
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const grid = new Float32Array(nx * ny * nz).fill(1);
  const at = (i: number, j: number, k: number): number => i + nx * (j + ny * k);

  // Blocks far from the surface are skipped: one sample in the middle tells.
  const B = 6;
  const reach = B * cell * 0.5 * Math.sqrt(3) * 1.9 + cell * 2;
  for (let k0 = 0; k0 < nz; k0 += B)
    for (let j0 = 0; j0 < ny; j0 += B)
      for (let i0 = 0; i0 < nx; i0 += B) {
        const mid = f(min[0] + (i0 + B / 2) * cell, min[1] + (j0 + B / 2) * cell, min[2] + (k0 + B / 2) * cell);
        const far = Math.abs(mid) > reach;
        for (let k = k0; k < Math.min(nz, k0 + B); k++)
          for (let j = j0; j < Math.min(ny, j0 + B); j++)
            for (let i = i0; i < Math.min(nx, i0 + B); i++)
              grid[at(i, j, k)] = far ? mid : f(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
      }

  const index = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const corner = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let inside = 0;
        for (let c = 0; c < 8; c++) {
          const v = grid[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]!;
          corner[c] = v;
          if (v < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        let sx = 0, sy = 0, sz = 0, n = 0;
        for (let a = 0; a < 8; a++)
          for (const bit of [1, 2, 4]) {
            if (a & bit) continue;
            const va = corner[a]!, vb = corner[a | bit]!;
            if (va < 0 === vb < 0) continue;
            const t = va / (va - vb);
            sx += (a & 1) + (bit === 1 ? t : 0);
            sy += ((a >> 1) & 1) + (bit === 2 ? t : 0);
            sz += (a >> 2) + (bit === 4 ? t : 0);
            n++;
          }
        index[at(i, j, k)] = pos.length / 3;
        pos.push(min[0] + (i + sx / n) * cell, min[1] + (j + sy / n) * cell, min[2] + (k + sz / n) * cell);
      }

  const faces: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) faces.push(a, c, b, a, d, c);
    else faces.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const v = grid[at(i, j, k)]! < 0;
        if (v !== grid[at(i + 1, j, k)]! < 0)
          quad(index[at(i, j - 1, k - 1)]!, index[at(i, j, k - 1)]!, index[at(i, j, k)]!, index[at(i, j - 1, k)]!, !v);
        if (v !== grid[at(i, j + 1, k)]! < 0)
          quad(index[at(i - 1, j, k - 1)]!, index[at(i - 1, j, k)]!, index[at(i, j, k)]!, index[at(i, j, k - 1)]!, !v);
        if (v !== grid[at(i, j, k + 1)]! < 0)
          quad(index[at(i - 1, j - 1, k)]!, index[at(i, j - 1, k)]!, index[at(i, j, k)]!, index[at(i - 1, j, k)]!, !v);
      }

  const count = pos.length / 3;
  const normal = new Float32Array(count * 3);
  const color = new Float32Array(count * 3);
  const e = cell * 0.6;
  for (let i = 0; i < count; i++) {
    const x = pos[i * 3]!, y = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!;
    let gx = f(x + e, y, z) - f(x - e, y, z);
    let gy = f(x, y + e, z) - f(x, y - e, z);
    let gz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    gx /= l; gy /= l; gz /= l;
    normal.set([gx, gy, gz], i * 3);
    let open = 0;
    for (const s of [0.35, 1, 2]) {
      const h = hollow * s;
      open += Math.min(1, Math.max(0, f(x + gx * h, y + gy * h, z + gz * h) / h));
    }
    const ao = 0.12 + 0.88 * Math.pow(open / 3, 1.4);
    const [r, g, b] = paint(x, y, z);
    color.set([r * ao, g * ao, b * ao], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.setIndex(faces);
  return geometry;
};

/** Scanned surfaces the sculpted things wear, and what moves them. Filled when the pictures have loaded. */
export const scans: Record<string, { d: THREE.Texture; n: THREE.Texture }> = {};
export const air = { uLife: { value: 0 }, uGale: { value: 0 } };
/** Cloth, hair and straw are never still: they breathe with the body and give to the wind. `loose` is in metres. */
const alive = (loose: number, body: boolean, veil = false): string => `
  { ${body ? 'transformed = bodyAt;' : ''} float ph = modelMatrix[3].x * 3.1 + modelMatrix[3].z * 2.3, y = position.y;
    float low = ${veil ? '.7 - .7 * smoothstep(-.5, -.06, y)' : 'clamp(1. - y / 1.25, 0., 1.)'}, chest = ${veil ? '0.' : 'exp(-pow((y - 1.18) / .3, 2.))'};
    transformed += normalize(objectNormal) * chest * ${body ? '.011 * uBreath' : '.006 * sin(uLife * 1.45 + ph)'};
    float wave = sin(uLife * 1.1 + y * 2.6 + ph) + .5 * sin(uLife * 2.7 + y * 5. + position.x * 6. + ph * 2.);
    float gale = uGale * (sin(uLife * 5.3 + y * 7. + position.x * 9.) + .6 * sin(uLife * 9.1 + position.z * 14.));
    transformed.xz += vec2(wave + gale * 1.6, .6 * cos(uLife * .9 + y * 3. + ph) + gale) * low * ${loose.toFixed(4)};
  }`;
/** Cloth on a head. At the top it goes where the head goes, on the shoulders it lies still, and between them it comes a little later. */
export type Veil = { uNow: { value: THREE.Quaternion }; uLate: { value: THREE.Quaternion } };
const veiled = /* glsl */ `
  uniform vec4 uNow, uLate;
  vec4 veil(float y){
    vec4 q = normalize(mix(uLate, uNow, smoothstep(-.17, .05, y)));
    return normalize(mix(vec4(0., 0., 0., 1.), q, smoothstep(-.34, -.05, y))); }
  vec3 turned(vec4 q, vec3 v){ return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }`;
export const enliven = (shader: { uniforms: Record<string, THREE.IUniform>; vertexShader: string }, loose: number, body?: Body, depth = false, sleeves = false, veil?: Veil): void => {
  Object.assign(shader.uniforms, air, body?.uniforms, veil);
  const go = 'vec3 bodyAt = position; mat3 bodyTurn = limbs(bodyAt);';
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nuniform float uLife, uGale, uBreath;${body ? (sleeves ? `\n#define SLEEVES${limbs}` : limbs) : ''}${veil ? veiled : ''}`)
    .replace('#include <beginnormal_vertex>', body && !depth ? `#include <beginnormal_vertex>\n${go} objectNormal = bodyTurn * objectNormal;` : `#include <beginnormal_vertex>${veil ? '\nobjectNormal = turned(veil(position.y), objectNormal);' : ''}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${veil ? 'transformed = turned(veil(position.y), transformed);\n' : ''}${body && depth ? `${go} vec3 objectNormal = bodyTurn * normal;` : depth ? 'vec3 objectNormal = normal;' : ''}${alive(loose, Boolean(body), Boolean(veil))}`);
};

/** What a bent body throws its shadow with. */
export const shade = (loose: number, body?: Body, sleeves = false, veil?: Veil): THREE.Material => {
  const d = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  d.onBeforeCompile = (shader) => enliven(shader, loose, body, true, sleeves, veil);
  d.customProgramCacheKey = () => `shade${loose}${sleeves}${Boolean(body)}${Boolean(veil)}`;
  return d;
};

const grain = /* glsl */ `
  varying vec3 vAt;
  uniform vec3 uGrain;
  uniform float uWeave, uCrack;
  float gh(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float gn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
    return mix(mix(mix(gh(i), gh(i+vec3(1,0,0)), f.x), mix(gh(i+vec3(0,1,0)), gh(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(gh(i+vec3(0,0,1)), gh(i+vec3(1,0,1)), f.x), mix(gh(i+vec3(0,1,1)), gh(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float surf(vec3 p){
    float n = gn(p * uGrain) * .5 + gn(p * uGrain * 2.3 + 7.) * .3 + gn(p * uGrain * 5.1 + 3.) * .2;
    if (uWeave > 0.) {
      vec2 w = vec2(atan(p.x, p.z) * .16, p.y) * uWeave;
      w += .35 * vec2(gn(p * 60.), gn(p * 60. + 9.));
      vec2 i = floor(w), f = fract(w) - .5;
      bool warp = mod(i.x + i.y, 2.) < 1.;
      vec2 t = warp ? f : f.yx;
      float yarn = sqrt(max(0., 1. - 3.6 * t.x * t.x)) * (.72 + .28 * cos(t.y * 3.1416)) * (.75 + .5 * gh(vec3(warp ? i.x : i.y, warp ? 1. : 2., 3.)));
      vec2 fine = fwidth(w);
      n = mix(n, n * .35 + yarn * .65, clamp(1.3 - max(fine.x, fine.y) * 1.6, 0., 1.));
    }
    if (uCrack > 0.) {
      float a = abs(gn(p * 31. + 2.2 * gn(p * 16.)) - .5), b = abs(gn(p * 84. + 1.6 * gn(p * 47. + 3.)) - .5);
      float lines = (1. - smoothstep(0., .028, a)) * .85 + (1. - smoothstep(0., .05, b)) * .4;
      float pits = smoothstep(.66, .82, gn(p * 260.)) * .6 + smoothstep(.62, .8, gn(p * 95. + 9.)) * .35;
      n = max(0., n - uCrack * min(.75, lines + pits) * .62);
    }
    return n;
  }`;

/** Carved wood, bone or cloth: vertex colours broken up by a grain that is part of the solid. */
export const solid = (o: {
  grain: [number, number, number]; bump: number; roughness: number; weave?: number; contrast?: number; double?: boolean;
  /** A scan, how many metres one repeat of it covers, and how deep its threads are. */
  scan?: { name: string; size: number; deep: number }; loose?: number; crack?: number;
  /** How far light goes into it, as into skin: 0 to 1. */
  flesh?: number;
  /** What bends it, and for a hand what bends its fingers. */
  body?: Body; sleeves?: boolean; veil?: Veil; fingers?: Record<string, THREE.IUniform>;
}): THREE.MeshStandardMaterial => {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: o.roughness, metalness: 0, side: o.double ? THREE.DoubleSide : THREE.FrontSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGrain = { value: new THREE.Vector3(...o.grain) };
    shader.uniforms.uWeave = { value: o.weave ?? 0 };
    shader.uniforms.uCrack = { value: o.crack ?? 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt, vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvUp = objectNormal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${grain}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float gs = surf(vAt);
        diffuseColor.rgb *= mix(1., gs * 1.7, ${(o.contrast ?? 0.6).toFixed(3)});`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (.5 - gs) * .35, .05, 1.);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          vec2 dh = vec2(dFdx(gs), dFdy(gs)) * ${o.bump.toFixed(5)};
          normal = normalize(abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2)); }`);
    // Light goes in, and comes out red a little way past the edge of the shade.
    if (o.flesh) shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace('vec3 diffuseBRDF = BRDF_Lambert( material.diffuseContribution );',
      `vec3 diffuseBRDF = BRDF_Lambert( material.diffuseContribution );
      vec3 seep = vec3(.42, .19, .11) * ${o.flesh.toFixed(2)}; irradiance = clamp((dot(geometryNormal, directLight.direction) + seep) / (1. + seep), 0., 1.) * directLight.color;`));
    const cover = o.scan && scans[o.scan.name];
    if (o.scan && cover) {
      Object.assign(shader.uniforms, { tScan: { value: cover.d }, tThread: { value: cover.n } });
      const k = (1 / o.scan.size).toFixed(3);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D tScan, tThread; varying vec3 vUp;')
        .replace('float gs = surf(vAt);', `float gs = surf(vAt);
          vec3 tw = pow(abs(normalize(vUp)), vec3(6.)); tw /= tw.x + tw.y + tw.z;
          vec3 ta = (vAt + .012 * vec3(gn(vAt * 9.), gn(vAt * 9. + 5.), gn(vAt * 9. + 11.))) * ${k};
          float thread = dot(tw, vec3(dot(texture2D(tScan, ta.zy).rgb, vec3(.333)), dot(texture2D(tScan, ta.xz).rgb, vec3(.333)), dot(texture2D(tScan, ta.xy).rgb, vec3(.333))));
          diffuseColor.rgb *= clamp(pow(thread / .42, 2.4), .25, 2.2);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { vec3 nx = texture2D(tThread, ta.zy).xyz * 2. - 1., ny = texture2D(tThread, ta.xz).xyz * 2. - 1., nz = texture2D(tThread, ta.xy).xyz * 2. - 1.;
            vec3 bend = tw.x * vec3(0., nx.y, nx.x) + tw.y * vec3(ny.x, 0., ny.y) + tw.z * vec3(nz.x, nz.y, 0.);
            normal = normalize(normal + (viewMatrix * vec4(bend, 0.)).xyz * ${o.scan.deep.toFixed(3)}); }`);
    }
    if (o.loose) enliven(shader, o.loose, o.body, false, o.sleeves, o.veil);
    if (o.fingers) {
      Object.assign(shader.uniforms, air, o.fingers);
      // Each finger closes a little on its own.
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uLife; uniform vec2 uCurl;')
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          float fk = smoothstep(-.06, -.2, position.y), fa = -fk * (uCurl.x + uCurl.y * max(0., sin(uLife * 8.5 + floor((position.x + .06) / .026) * 1.1)));
          mat3 fm = mat3(1., 0., 0., 0., cos(fa), sin(fa), 0., -sin(fa), cos(fa));
          objectNormal = fm * objectNormal;`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = vec3(0., -.08, 0.) + fm * (position - vec3(0., -.08, 0.));');
    }
  };
  const key = `solid${JSON.stringify({ ...o, body: Boolean(o.body), fingers: Boolean(o.fingers) })}`;
  material.customProgramCacheKey = () => key;
  return material;
};
