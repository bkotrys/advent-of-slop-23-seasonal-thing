import * as THREE from 'three';
import { ball, egg, noise, rod, sculpt, smax, smin, solid } from './sdf';
import type { Paint, Sdf } from './sdf';

// What makes a face a face: lids that close, teeth set in gums, and skin over bone.

export type Rgb = [number, number, number];
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const blend = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const step = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Several sizes of noise at once, -1 to 1. */
export const rough = (x: number, y: number, z: number): number => 0.55 * noise(x, y, z) + 0.28 * noise(x * 2.1 + 5, y * 2.1, z * 2.1) + 0.17 * noise(x * 4.3, y * 4.3 + 9, z * 4.3);
/** Fine lines where a noise crosses zero: wrinkles, cracks, veins. */
export const lines = (x: number, y: number, z: number, wide: number): number => step(wide, 0, Math.abs(rough(x, y, z)));

export const mesh = (g: THREE.BufferGeometry, m: THREE.Material): THREE.Mesh => {
  const made = new THREE.Mesh(g, m);
  made.castShadow = true;
  made.receiveShadow = true;
  return made;
};

export const lidSkin = solid({ grain: [620, 500, 620], bump: 0.0004, roughness: 0.42, contrast: 0.4, flesh: 0.5 });
const enamel = solid({ grain: [420, 150, 420], bump: 0.0003, roughness: 0.24, contrast: 0.4, flesh: 0.25 });

export type Lid = { o: THREE.Object3D; /** Turned this far when open, and when shut. */ open: number; shut: number };

/** Two eyes in their sockets, a wet shadow under the lids, and lids that can close over them. */
export const eyesIn = (head: THREE.Group, m: THREE.Material, at: Rgb, r: number, o: { skin: Paint; upper: number; lower: number; slant?: number; /** How far the eyes look to the sides. */ turn?: number; lash?: (from: THREE.BufferGeometry) => THREE.Object3D }): Lid[] => {
  const lids: Lid[] = [];
  const shell = (edge: number, up: number): THREE.BufferGeometry => {
    const f: Sdf = (x, y, z) => {
      const l = Math.hypot(x, y, z), rim = edge * (1 - 0.72 * x * x);
      const over = (y * Math.cos(rim) - z * Math.sin(rim)) * up;
      // Folded once above the lashes, and creased along the edge.
      const fold = 0.035 * step(0.2, 0, Math.abs(over - 0.42)) - 0.05 * step(0.16, 0.02, over);
      const thick = 1.17 - fold * 0.9 + 0.018 * noise(x * 4, y * 16, z * 5) + 0.012 * noise(x * 11, y * 30, z * 9);
      let d = Math.max(l - thick, 1.035 - l);
      d = smax(d, -over, 0.05);
      return Math.max(d, -z - 0.35);
    };
    return sculpt(f, [-1.3, -1.3, -0.45], [1.3, 1.3, 1.35], 0.052, (x, y, z) => {
      const rim = edge * (1 - 0.72 * x * x), over = (y * Math.cos(rim) - z * Math.sin(rim)) * up;
      // The wet red line where the lid ends.
      return blend(o.skin(at[0] + x * r, at[1] + y * r, at[2] + z * r), [0.2, 0.045, 0.035], step(0.1, 0.0, over) * 0.75);
    }, 0.3);
  };
  const upper = shell(o.upper, 1), lower = shell(-o.lower, -1);
  const wet = new THREE.SphereGeometry(r * 1.022, 32, 24);
  {
    const p = wet.getAttribute('position'), c = new Float32Array(p.count * 4);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) / r, a = Math.asin(Math.max(-1, Math.min(1, p.getY(i) / r / 1.022)));
      const top = o.upper * (1 - 0.72 * x * x), low = -o.lower * (1 - 0.72 * x * x);
      c[i * 4 + 3] = Math.min(0.96, step(0.34, -0.06, top - a) * 0.92 + step(0.2, -0.04, a - low) * 0.75 + step(0.45, 0.95, Math.abs(x)) * 0.8);
    }
    wet.setAttribute('color', new THREE.BufferAttribute(c, 4));
  }
  const dim = new THREE.MeshBasicMaterial({ color: 0x120504, vertexColors: true, transparent: true, depthWrite: false });
  for (const s of [-1, 1]) {
    const place = new THREE.Group();
    place.position.set(at[0] * s, at[1], at[2]);
    place.rotation.set(0, (o.turn ?? 0) * s, (o.slant ?? 0) * s, 'YXZ');
    const e = new THREE.Mesh(new THREE.SphereGeometry(r, 40, 30), m);
    e.name = 'eye';
    e.castShadow = false;
    e.receiveShadow = true;
    place.add(e, new THREE.Mesh(wet, dim));
    for (const [g, up] of [[upper, true], [lower, false]] as const) {
      const lid = mesh(g, lidSkin);
      lid.scale.setScalar(r);
      place.add(lid);
      if (o.lash && up) lid.add(o.lash(g));
      lids.push({ o: lid, open: 0, shut: up ? (o.upper + o.lower) * 0.86 : -(o.upper + o.lower) * 0.14 });
    }
    head.add(place);
  }
  return lids;
};

/** The hole an eye sits in, for a face. `d` is the face so far. */
export const socket = (d: number, a: number, y: number, z: number, at: Rgb, r: number, wide = 1.25, high = 0.98, turn = 0): number => {
  d = smax(d, -ball(a, y, z, ...at, r * 1.1), 0.002);
  const c = Math.cos(turn), s = Math.sin(turn), px = a - at[0], pz = z - at[2];
  return smax(d, -egg(px * c - pz * s, y - at[1], px * s + pz * c, 0, 0, r * 1.1, r * wide, r * high, r * 1.3), r * 0.22);
};

export type Tooth = { at: Rgb; /** Which way it faces, seen from above. */ turn: number; wide: number; high: number; deep: number; /** 0 blunt, 1 a fang. */ sharp: number; tilt?: number };
/** Teeth along a jaw. `up`: they grow upwards. */
export const row = (list: Tooth[], up: boolean, old: number): THREE.Mesh => {
  const s = up ? 1 : -1;
  const one = (t: Tooth, x: number, y: number, z: number): number => {
    let px = x - t.at[0], pz = z - t.at[2];
    const c = Math.cos(t.turn), q = Math.sin(t.turn);
    [px, pz] = [px * c - pz * q, px * q + pz * c];
    const v = ((y - t.at[1]) * s) / t.high;
    px -= (t.tilt ?? 0) * v * t.wide;
    pz += t.sharp * 0.35 * t.deep * v * v;
    // Narrow at the gum, widest above it, and closing to an edge or to a point.
    const taper = t.sharp ? Math.max(0.04, 1 - Math.max(0, v) ** 1.35) : v < 0.35 ? 0.8 + 0.2 * step(-0.2, 0.35, v) : 1 - 0.12 * step(0.5, 1, v);
    const w = t.wide * 0.5 * taper, d = t.deep * 0.5 * (t.sharp ? taper : 1 - 0.55 * step(0.1, 1, v));
    const k = 0.3 * Math.min(w, d);
    const ox = Math.abs(px) - w + k, oy = Math.abs(v - 0.3) * t.high - 0.7 * t.high + k, oz = Math.abs(pz) - d + k;
    return Math.hypot(Math.max(ox, 0), Math.max(oy, 0), Math.max(oz, 0)) + Math.min(0, Math.max(ox, oy, oz)) - k;
  };
  const f: Sdf = (x, y, z) => { let d = 1; for (const t of list) d = Math.min(d, one(t, x, y, z)); return d + 0.00025 * noise(x * 700, y * 260, z * 700); };
  const box = new THREE.Box3();
  for (const t of list) { box.expandByPoint(new THREE.Vector3(...t.at)); box.expandByPoint(new THREE.Vector3(t.at[0], t.at[1] + s * t.high, t.at[2])); }
  box.expandByScalar(Math.max(...list.map((t) => t.wide)));
  const size = Math.min(...list.map((t) => t.wide));
  return mesh(sculpt(f, box.min.toArray(), box.max.toArray(), Math.max(0.0009, size * 0.15), (x, y, z) => {
    let near = list[0]!, d = 1;
    for (const t of list) { const e = Math.hypot(x - t.at[0], z - t.at[2]); if (e < d) { d = e; near = t; } }
    const v = ((y - near.at[1]) * s) / near.high, own = noise(near.at[0] * 900, 3, near.at[2] * 900);
    const crown = blend([0.62, 0.52, 0.34], [0.42, 0.3, 0.15], Math.min(1, old * (0.6 + 0.5 * own)));
    let c = blend([0.15, 0.075, 0.035], crown, step(-0.05, 0.42, v + 0.1 * noise(x * 500, y * 200, z * 500)));
    c = blend(c, [0.06, 0.035, 0.02], old * step(0.35, 0.75, noise(x * 330, y * 160, z * 330)) * 0.8);
    return blend(c, [0.1, 0.05, 0.03], lines(x * 300, y * 60, z * 300, 0.06) * 0.5 * old);
  }, 0.004), enamel);
};

/** Fourteen teeth on the arch of a human jaw, whose front is at `front` and which goes back by `curve`. */
export const human = (y: number, front: number, curve: number, high: number, up: boolean, old: number): THREE.Mesh => {
  const wide = [0.0086, 0.0068, 0.0076, 0.007, 0.0068, 0.0098, 0.0094], small = up ? 0.78 : 1, list: Tooth[] = [];
  for (const side of [-1, 1]) {
    let x = 0.0002;
    wide.forEach((w0, i) => {
      const w = w0 * (i < 2 ? small : 1), slope = 2 * curve * x, dx = w / Math.hypot(1, slope) / 2;
      x += dx;
      const h = high * (1 + 0.14 * noise(i * 3.7, side * 5, up ? 1 : 8) + (i === 2 ? 0.18 : 0) - i * 0.03);
      list.push({ at: [side * x, y + 0.0009 * noise(i * 9, side, 4), front - curve * x * x], turn: side * Math.atan(2 * curve * x) + 0.16 * noise(i * 5, side * 3, up ? 2 : 6), wide: w * 0.97, high: h, deep: i > 2 ? 0.0085 : 0.0066, sharp: 0, tilt: 0.16 * noise(i * 7, side * 2, 1) });
      x += dx;
    });
  }
  return row(list, up, old);
};

/** The head of someone living, as cloth over it would feel it. */
export const under: Sdf = (x, y, z) => {
  const a = Math.abs(x);
  let d = egg(x, y, z, 0, 0.068, -0.016, 0.076, 0.086, 0.096);
  d = smin(d, egg(x, y, z, 0, -0.005, 0.026, 0.058, 0.082, 0.062), 0.04);
  d = smin(d, rod(a, y, z, 0.01, 0.052, 0.079, 0.009, 0.045, 0.053, 0.062, 0.009), 0.02);
  d = smin(d, egg(a, y, z, 0.044, 0.004, 0.058, 0.02, 0.017, 0.018), 0.025);
  d = smin(d, rod(x, y, z, 0, 0.04, 0.085, 0.0075, 0, 0.004, 0.106, 0.011), 0.014);
  d = smin(d, egg(a, y, z, 0.011, 0.001, 0.094, 0.008, 0.007, 0.011), 0.01);
  d = smin(d, egg(x, y, z, 0, -0.036, 0.078, 0.025, 0.011, 0.014), 0.018);
  d = smin(d, egg(x, y, z, 0, -0.074, 0.068, 0.02, 0.015, 0.017), 0.022);
  d = smax(d, -egg(a, y, z, 0.033, 0.034, 0.098, 0.022, 0.014, 0.022), 0.012);
  return d;
};
export const EYE: Rgb = [0.0322, 0.034, 0.0635];

/** Dead a long time in a dry place: skin like paper over a skull, gone in places. */
const dried: Sdf = (x, y, z) => {
  const a = Math.abs(x);
  let d = egg(x, y, z, 0, 0.064, -0.022, 0.0735, 0.083, 0.092);
  d = smin(d, egg(x, y, z, 0, 0.078, 0.034, 0.055, 0.05, 0.043), 0.03);
  d = smax(d, -egg(a, y, z, 0.087, 0.045, 0.036, 0.018, 0.036, 0.042), 0.022);
  // Brow, cheekbones and their arches.
  d = smin(d, rod(a, y, z, 0.009, 0.0505, 0.0785, 0.0075, 0.041, 0.0545, 0.064, 0.007), 0.014);
  d = smin(d, rod(a, y, z, 0.041, 0.0545, 0.064, 0.0065, 0.0505, 0.028, 0.05, 0.0055), 0.009);
  d = smin(d, rod(x, y, z, 0, 0.012, 0.056, 0.027, 0, -0.03, 0.056, 0.026), 0.022);
  d = smin(d, egg(a, y, z, 0.0465, 0.0045, 0.0525, 0.0165, 0.0098, 0.0125), 0.02);
  d = smin(d, rod(a, y, z, 0.044, 0.002, 0.059, 0.0072, 0.026, -0.017, 0.0665, 0.0085), 0.016);
  d = smin(d, rod(a, y, z, 0.0515, 0.026, 0.049, 0.0052, 0.049, 0.007, 0.053, 0.0078), 0.01);
  d = smin(d, rod(a, y, z, 0.0505, 0.004, 0.05, 0.0058, 0.0695, 0.008, -0.004, 0.0045), 0.011);
  d = smin(d, egg(x, y, z, 0, -0.03, 0.05, 0.0315, 0.0135, 0.0345), 0.012);
  // What is left of the nose.
  d = smin(d, rod(x, y, z, 0, 0.044, 0.08, 0.0062, 0, 0.018, 0.0945, 0.0052), 0.011);
  d = smax(d, -egg(a, y + 0.35 * a, z, 0.0062, -0.001, 0.089, 0.0062, 0.0155, 0.026), 0.004);
  d = socket(d, a, y, z, EYE, 0.0128, 1.42, 1.18);
  // Roots of the teeth, under skin drawn back from them.
  if (z > 0.03 && y < 0 && y > -0.05) d -= 0.0016 * step(-0.048, -0.034, y) * step(0, -0.02, y) * Math.max(0, Math.cos(Math.atan2(x, z - 0.03) * 21));
  // The neck: cords, and nothing between them.
  const cords = 0.0045 * Math.cos(Math.atan2(x, z + 0.03) * 9 + 1.5 * noise(x * 20, y * 7, z * 20));
  d = smin(d, rod(x, y, z, 0, -0.03, -0.028, 0.037, 0, -0.26, -0.05, 0.043) - cords, 0.022);
  const crease = 0.0011 * lines(x * 34, y * 62, z * 34, 0.12) + 0.0007 * lines(x * 120, y * 90, z * 120, 0.14);
  return d + crease + 0.0011 * rough(x * 42, y * 42, z * 42);
};
/** Where the skin has gone and the bone shows: above 0. */
const bare = (x: number, y: number, z: number): number => rough(x * 15 + 3.3, y * 15 + 1.2, z * 15) - 0.2 + 0.35 * step(0.1, 0.15, y) * step(-0.03, 0.05, x) - 0.5 * step(-0.05, -0.1, y);
const husk: Paint = (x, y, z) => {
  const b = bare(x, y, z), a = Math.abs(x);
  let skin = blend([0.27, 0.185, 0.115], [0.1, 0.068, 0.046], 0.5 + 0.6 * rough(x * 17, y * 17 + 4, z * 17));
  skin = blend(skin, [0.44, 0.325, 0.205], 0.55 * step(0.1, 0.6, rough(x * 55, y * 40, z * 55)));
  skin = blend(skin, [0.028, 0.014, 0.01], 0.75 * lines(x * 34, y * 62, z * 34, 0.1));
  skin = blend(skin, [0.03, 0.014, 0.011], 0.8 * step(0.0225, 0.012, Math.hypot((a - 0.0325) * 0.8, y - 0.031)) * step(0.03, 0.06, z));
  let bone = blend([0.6, 0.5, 0.34], [0.3, 0.215, 0.12], 0.5 + 0.55 * rough(x * 26, y * 26, z * 26));
  bone = blend(bone, [0.05, 0.03, 0.02], 0.8 * lines(x * 22 + 7, y * 22, z * 22, 0.022));
  // The torn edge is dark, and stands a little away.
  return blend(blend(skin, bone, step(0.0, 0.03, b)), [0.022, 0.011, 0.008], step(0.035, 0.0, Math.abs(b - 0.008)) * 0.85);
};

export const corpse = (m: THREE.Material, bone: THREE.Material): { head: THREE.Group; jaw: THREE.Group; lids: Lid[] } => {
  const head = new THREE.Group();
  const f: Sdf = (x, y, z) => dried(x, y, z) + 0.0017 * step(-0.005, 0.02, bare(x, y, z));
  head.add(mesh(sculpt(f, [-0.09, -0.26, -0.125], [0.09, 0.16, 0.115], 0.0024, husk, 0.012), bone));
  const lids = eyesIn(head, m, EYE, 0.0122, { skin: (x, y, z) => blend([0.15, 0.1, 0.064], [0.06, 0.04, 0.028], 0.5 + 0.5 * noise(x * 160, y * 300, z * 160)), upper: 0.42, lower: 0.38, slant: -0.12 });
  head.add(human(-0.0425, 0.0815, 21, 0.0118, false, 0.9));

  // The jaw hangs from just before the ears.
  const jaw = new THREE.Group(), py = -0.004, pz = 0.004;
  jaw.position.set(0, py, pz);
  const under2: Sdf = (x, y0, z0) => {
    const a = Math.abs(x), y = y0 + py, z = z0 + pz;
    let d = rod(a, y, z, 0.009, -0.0835, 0.0655, 0.0115, 0.0475, -0.062, 0.014, 0.0098);
    d = smin(d, egg(x, y, z, 0, -0.0875, 0.0695, 0.0165, 0.0115, 0.0105), 0.011);
    d = smin(d, rod(a, y, z, 0.0475, -0.062, 0.014, 0.0098, 0.0565, -0.008, 0.003, 0.0068), 0.014);
    d = smin(d, egg(x, y, z, 0, -0.0705, 0.046, 0.03, 0.0095, 0.034), 0.01);
    d = smax(d, -egg(x, y, z, 0, -0.063, 0.036, 0.0215, 0.014, 0.034), 0.006);
    // A strap of skin from the cheek, with holes worn in it.
    const strap = Math.max(Math.abs(a - 0.0475 + 0.12 * (z - 0.03)) - 0.0021, egg(a, y, z, 0.046, -0.034, 0.031, 0.03, 0.036, 0.026), -(rough(x * 38, y * 30, z * 38 + 2) + 0.42) * 0.01);
    d = smin(d, strap, 0.006);
    const crease = 0.001 * lines(x * 38, y * 60, z * 38, 0.12);
    return d + crease + 0.0009 * rough(x * 46, y * 46, z * 46) + 0.0015 * step(-0.005, 0.02, bare(x, y, z));
  };
  jaw.add(mesh(sculpt(under2, [-0.075, -0.105, -0.025], [0.075, 0.022, 0.095], 0.0022, (x, y, z) => husk(x, y + py, z + pz), 0.01), bone));
  const low = human(-0.0668 - py, 0.0775 - pz, 21, 0.0105, true, 1);
  jaw.add(low);
  head.add(jaw);
  return { head, jaw, lids };
};

/** Twisted from three, laid along a path. */
export const rope = (path: Rgb[], thick: number, closed: boolean, m: THREE.Material): THREE.Mesh => {
  const line = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)), closed), long = line.getLength();
  const n = Math.max(24, Math.round(long / (thick * 0.55))), frames = line.computeFrenetFrames(n, closed);
  const at: number[] = [], normal: number[] = [], index: number[] = [], sides = 6;
  for (let k = 0; k < 3; k++) {
    const from = at.length / 3;
    for (let i = 0; i <= n; i++) {
      const u = i / n, c = line.getPointAt(u), a = u * Math.round(long / (thick * 5.5)) * Math.PI * 2 + (k * Math.PI * 2) / 3;
      const N = frames.normals[i]!, B = frames.binormals[i]!, T = frames.tangents[i]!;
      c.addScaledVector(N, Math.cos(a) * thick * 0.52).addScaledVector(B, Math.sin(a) * thick * 0.52);
      const own = thick * 0.56 * (1 + 0.14 * noise(i * 0.7, k * 4, 1));
      for (let s = 0; s < sides; s++) {
        const q = (s / sides) * Math.PI * 2, o = new THREE.Vector3().addScaledVector(N, Math.cos(q)).addScaledVector(B, Math.sin(q)).addScaledVector(T, 0.12 * noise(i * 3, s * 5, k));
        at.push(c.x + o.x * own, c.y + o.y * own, c.z + o.z * own);
        normal.push(o.x, o.y, o.z);
        if (i < n) { const p = from + i * sides + s, r = from + i * sides + ((s + 1) % sides); index.push(p, r, p + sides, r, r + sides, p + sides); }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setIndex(index);
  return mesh(g, m);
};
/** A ring of it, tied at `knot` (an angle from the front) with two loose ends. */
export const tied = (wide: number, deep: number, thick: number, ends: number, knot: number, m: THREE.Material): THREE.Group => {
  const g = new THREE.Group(), on = (a: number, out = 0, y = 0): Rgb => [Math.sin(a) * (wide + out), y, Math.cos(a) * (deep + out)];
  for (const k of ends > 0.06 ? [0, 1] : [0])
    g.add(rope(Array.from({ length: 18 }, (_, i) => on((i / 18) * Math.PI * 2, 0.002 * noise(i, k, 3), (k - 0.3) * thick * 1.9 + 0.004 * noise(i * 0.6, 2, k * 5))), thick, true, m));
  const c = on(knot, thick * 1.2);
  g.add(rope([[-1, 0.4, 0.2], [0.2, 1, 0.8], [1, -0.2, 0.3], [0, -0.9, 0.9], [-0.8, 0.3, 0.9]].map((p) => [c[0] + p[0]! * thick * 1.3, c[1] + p[1]! * thick * 1.3, c[2] + p[2]! * thick * 1.1] as Rgb), thick * 0.95, true, m));
  for (const s of [-1, 1]) g.add(rope([[0, 0, 0.4], [s * 0.1, -0.12, 0.25], [s * 0.16, -0.5, 0.05], [s * 0.12, -1, 0.02]].map((p) => [c[0] + p[0]! * ends, c[1] + p[1]! * ends * (s > 0 ? 1 : 0.76), c[2] + p[2]! * thick * 2] as Rgb), thick * 0.9, false, m));
  return g;
};
