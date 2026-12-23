import * as THREE from 'three';
import type { Veil } from './sdf';
import { ball, carve, egg, named, noise, rod, sculpt, shade, smax, smin, solid, tape } from './sdf';
import type { Paint, Sdf } from './sdf';
import { gaze } from './eyes';
import { Body } from './body';
import { strands } from './hair';
import { drape, finish, hang, weave } from './drape';
import type { Sheet } from './drape';
import { blend, corpse, EYE, eyesIn, lerp, lidSkin, lines, mesh, rough, row, socket, step, tied, under } from './faces';
import type { Lid, Rgb, Tooth } from './faces';
import type { Coat } from './hair';

// The carolers: kolędnicy, who go from house to house in masks. The goat, the straw bear, Death, and two in sacks.

export type Who = 'goat' | 'bear' | 'death' | 'sack' | 'child';
export type Figure = { who: Who; root: THREE.Group; head: THREE.Group; jaw: THREE.Object3D | null; eyes: THREE.MeshStandardMaterial; balls: THREE.Object3D[]; height: number;
  /** Inside the head and the body, for the small movements that go on under what the story asks for. */
  skull: THREE.Group; body: Body; prop: THREE.Object3D | null; lids: Lid[]; /** Cloth on the head. */ veil: Veil | null };

const carved = solid({ grain: [95, 14, 60], bump: 0.004, roughness: 0.62, contrast: 0.75 });
const bone = solid({ grain: [130, 90, 130], bump: 0.0011, roughness: 0.56, contrast: 0.75, crack: 1 });
/** Skin that has dried on the bone. */
const parched = solid({ grain: [340, 260, 340], bump: 0.0007, roughness: 0.58, contrast: 0.55, crack: 0.5, flesh: 0.12 });
/** Bare skin on a muzzle: pores, creases, and wet. */
const snout = solid({ grain: [330, 300, 330], bump: 0.0008, roughness: 0.42, contrast: 0.55, crack: 0.5, flesh: 0.3 });
const skin = (body: Body, i: number): THREE.Material => solid({ grain: [520, 430, 520], bump: 0.0005, roughness: 0.5, contrast: 0.4, crack: 0.25, flesh: 0.4, fingers: body.fingers[i]! });
const woven = { grain: [70, 26, 70] as Rgb, bump: 0.0006, roughness: 0.95, contrast: 0.45, double: true, scan: { name: 'linen', size: 0.3, deep: 0.9 } };
const cloth = solid({ ...woven, loose: 0.012 });
const burlap = solid({ grain: [60, 60, 60], bump: 0.0008, roughness: 1, contrast: 0.5, double: true, scan: { name: 'linen', size: 0.62, deep: 1.5 } });
/** An old glove: greased, cracked where it bends. */
const leather = solid({ grain: [260, 210, 260], bump: 0.0008, roughness: 0.86, contrast: 0.6, crack: 0.9 });
const wool = solid({ grain: [420, 420, 420], bump: 0.0011, roughness: 1, contrast: 0.7, double: true, scan: { name: 'linen', size: 0.24, deep: 1.1 } });

const cord = solid({ grain: [900, 900, 900], bump: 0.0003, roughness: 0.9, contrast: 0.5 });
const hemp = new THREE.MeshStandardMaterial({ color: 0x8a6a40, roughness: 1 });
const strawRope = new THREE.MeshStandardMaterial({ color: 0xa07a38, roughness: 0.85 });

type Head = { head: THREE.Group; jaw: THREE.Object3D | null; lids: Lid[] };

/** Hair on a surface; the same animal grows it only once. */
const furred = (from: THREE.BufferGeometry, o: Coat): THREE.Mesh => strands(tape.name ? `${tape.name}:${o.count}:${o.length}` : '', from, o);

type Pose = { shoulder: number; hem: number; wide: number; stoop: number; seed: number; hands: [Rgb, Rgb]; bend: number };

/** A heavy garment over a body: folds that widen to the hem, and two hanging arms. */
const garment = (o: Pose): Sdf => (x, y, z) => {
  const t = Math.min(1, Math.max(0, y / o.shoulder));
  const lean = o.stoop * t * t;
  const qz = z - lean;
  const angle = Math.atan2(x, qz);
  const slow = noise(x * 3 + o.seed, y * 1.3, z * 3);
  const amp = (1 - t) * 0.04 + 0.007;
  let r = lerp(o.hem, 0.21 * o.wide, t ** 0.6);
  r += amp * Math.sin(angle * 8 + slow * 4 + o.seed) + amp * 0.5 * Math.sin(angle * 17 + slow * 7);
  let d = (Math.hypot(x, qz * 1.35) - r) * 0.72;
  d = smax(d, y - (o.shoulder - 0.09), 0.16);
  d = smin(d, egg(x, y, z, 0, o.shoulder - 0.09, o.stoop, 0.25 * o.wide, 0.12, 0.16), 0.09);
  d = smin(d, rod(x, y, z, 0, o.shoulder - 0.05, o.stoop, 0.09, 0, o.shoulder + 0.09, o.stoop + 0.03, 0.065), 0.06);
  for (const s of [0, 1] as const) {
    const h = o.hands[s];
    const sx = (s ? 1 : -1) * 0.23 * o.wide;
    const ex = (sx + h[0]) / 2 + (s ? 1 : -1) * o.bend, ey = (o.shoulder - 0.12 + h[1]) / 2 - 0.05, ez = (o.stoop + h[2]) / 2 - 0.05;
    const w = 0.012 * noise(x * 22, y * 16, z * 22);
    d = smin(d, rod(x, y, z, sx, o.shoulder - 0.12, o.stoop, 0.085, ex, ey, ez, 0.075) + w, 0.05);
    d = smin(d, rod(x, y, z, ex, ey, ez, 0.075, h[0], h[1], h[2], 0.088) + w, 0.04);
  }
  d += 0.006 * noise(x * 14 + o.seed, y * 9, z * 14);
  return smax(d, 0.015 + 0.012 * noise(x * 20, 0, z * 20) - y, 0.01);
};

const robe = (o: Pose, paint: Paint): THREE.BufferGeometry =>
  sculpt(garment(o), [-0.62, -0.02, -0.5], [0.62, o.shoulder + 0.2, 0.62], 0.017, paint, 0.07);

/** The body inside the clothes. */
const flesh = (o: Pose): Sdf => (x, y, z) => {
  const S = o.shoulder, w = o.wide, c = o.stoop;
  let d = rod(x, y, z, -0.15 * w, S - 0.075, c, 0.06, 0.15 * w, S - 0.075, c, 0.06);
  d = smin(d, egg(x, y, z, 0, S - 0.26, c * 0.75, 0.155 * w, 0.24, 0.108), 0.05);
  d = smin(d, egg(x, y, z, 0, S * 0.56, c * 0.2, 0.15 * w, 0.14, 0.112), 0.08);
  d = smin(d, rod(Math.abs(x), y, z, 0.085 * w, S * 0.52, 0, 0.082, 0.1 * w, 0.03, 0.02, 0.05), 0.05);
  d = smin(d, egg(Math.abs(x), y, z, 0.1 * w, 0.03, 0.06, 0.045, 0.04, 0.11), 0.03);
  d = smin(d, rod(x, y, z, 0, S - 0.06, c, 0.06, 0, S + 0.12, c + 0.03, 0.054), 0.05);
  for (const s of [0, 1] as const) {
    const h = o.hands[s], sx = (s ? 1 : -1) * 0.23 * w;
    const ex = (sx + h[0]) / 2 + (s ? 1 : -1) * o.bend, ey = (S - 0.12 + h[1]) / 2 - 0.05, ez = (c + h[2]) / 2 - 0.05;
    d = smin(d, rod(x, y, z, sx * 0.86, S - 0.09, c, 0.052, ex, ey, ez, 0.04), 0.03);
    d = smin(d, rod(x, y, z, ex, ey, ez, 0.04, h[0], h[1], h[2], 0.031), 0.012);
  }
  return Math.min(d, y - 0.004);
};

/** Its clothes: cut too wide, hung on the body and left to fall. `belt`: the height of a rope round the waist. */
const clothes = (o: Pose, paint: Paint, cell: number, belt?: { at: number; wide: number; deep: number }): THREE.BufferGeometry => drape(() => {
  const g = carve(garment(o), [-0.62, -0.02, -0.5], [0.62, o.shoulder + 0.2, 0.62], cell, () => [1, 1, 1]);
  const p = new Float32Array(g.getAttribute('position').array), flat = Float32Array.from(p);
  const arms = o.hands.map((h, i) => {
    const sx = (i ? 1 : -1) * 0.23 * o.wide, e: Rgb = [(sx + h[0]) / 2 + (i ? 1 : -1) * o.bend, (o.shoulder - 0.12 + h[1]) / 2 - 0.05, (o.stoop + h[2]) / 2 - 0.05];
    const l = Math.hypot(h[0] - e[0], h[1] - e[1], h[2] - e[2]);
    return { h, e, way: [(h[0] - e[0]) / l, (h[1] - e[1]) / l, (h[2] - e[2]) / l] as Rgb, s: [sx, o.shoulder - 0.12, o.stoop] as Rgb };
  });
  const past = (x: number, y: number, z: number): number => Math.max(...arms.map(({ h, way }) => Math.min((x - h[0]) * way[0] + (y - h[1]) * way[1] + (z - h[2]) * way[2] + 0.035, 0.13 - Math.hypot(x - h[0], y - h[1], z - h[2]))));
  const s: Sheet = { p, tri: Array.from(g.index!.array), rest: (a, b) => {
    const at = (k: number): number => (flat[a * 3 + k]! + flat[b * 3 + k]!) / 2, d = [0, 1, 2].map((k) => flat[a * 3 + k]! - flat[b * 3 + k]!) as Rgb;
    const x = at(0), y = at(1), z = at(2);
    let along = 1.02, round = 1.14 + 0.1 * noise(x * 2.3 + o.seed, y * 0.8, z * 2.3), axis: Rgb = [0, 1, 0];
    for (const m of arms) if (Math.min(rod(x, y, z, ...m.s, 0, ...m.e, 0), rod(x, y, z, ...m.e, 0, ...m.h, 0)) < 0.125) { axis = m.way; along = 1.3; round = 1.06; }
    const l = Math.hypot(...d), t = d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2];
    return Math.hypot(t * along, Math.sqrt(Math.max(0, l * l - t * t)) * round);
  } };
  hang(s, { body: flesh(o), fine: 0.011, thick: 0.006, seconds: 1.5, rub: 0.3, stiff: 0.03, held: (x, y, z) => y > o.shoulder + 0.005 || past(x, y, z) > -0.012,
    ...(belt && { tie: (q: Float32Array, u: number) => {
      const pull = 1 + 0.9 * (1 - step(0, 0.5, u));
      for (let i = 0; i < q.length; i += 3) {
        const off = Math.abs(flat[i + 1]! - belt.at);
        if (off > 0.02 || Math.abs(flat[i]!) > 0.3 * o.wide) continue;
        const cz = o.stoop * 0.3, l = Math.hypot(q[i]! / belt.wide, (q[i + 2]! - cz) / belt.deep) / pull;
        if (l > 1) { q[i]! /= l; q[i + 2] = cz + (q[i + 2]! - cz) / l; }
        q[i + 1]! += (belt.at + (flat[i + 1]! - belt.at) - q[i + 1]!) * 0.1;
      }
    } }) });
  const made = finish(s, paint, { smooth: 2, flat, cut: (x, y, z) => Math.max(past(x, y, z), 0.026 + 0.008 * noise(x * 14, 2, z * 14) - y, y - o.shoulder - 0.035 - 0.006 * noise(x * 20, 4, z * 20)) });
  // What was a sleeve before it sagged goes with the arm, and the seam under the arm gives.
  const own = new Float32Array((flat.length / 3) * 2);
  for (let i = 0; i < own.length / 2; i++) arms.forEach((m, k) => {
    const x = flat[i * 3]!, y = flat[i * 3 + 1]!, z = flat[i * 3 + 2]!;
    const d = Math.min(rod(x, y, z, ...m.s, 0, ...m.e, 0), rod(x, y, z, ...m.e, 0, ...m.h, 0)), inner = (x - m.s[0]) * (k ? 1 : -1);
    own[i * 2 + k] = step(0.155, 0.1, d) * step(-0.075, 0.0, inner + 0.25 * Math.max(0, m.s[1] - y - 0.1));
  });
  made.setAttribute('arm', new THREE.BufferAttribute(own, 2));
  return made;
});

/** A long hand, a little clawed. It hangs from the wrist along -y, its palm towards +z. `dead`: skin and bone. */
const handShapes = new Map<boolean, THREE.BufferGeometry>();
const hand = (left: boolean, m: THREE.Material, dead: boolean): THREE.Mesh => {
  let shape = handShapes.get(dead);
  if (!shape) {
    const fingers: Rgb[][] = [
      [[0.034, -0.078, 0], [0.041, -0.124, 0.012], [0.0405, -0.157, 0.031], [0.036, -0.179, 0.052]],
      [[0.0125, -0.084, 0], [0.0145, -0.137, 0.01], [0.014, -0.177, 0.031], [0.0115, -0.203, 0.056]],
      [[-0.0095, -0.082, 0], [-0.0125, -0.131, 0.011], [-0.013, -0.168, 0.032], [-0.0115, -0.192, 0.055]],
      [[-0.029, -0.074, 0], [-0.0365, -0.111, 0.011], [-0.039, -0.138, 0.029], [-0.037, -0.156, 0.047]],
      [[0.03, -0.024, 0.01], [0.056, -0.054, 0.026], [0.066, -0.086, 0.042], [0.0655, -0.111, 0.055]],
    ];
    const lean = dead ? 0.74 : 1, long = dead ? 0.03 : 0.016;
    /** For each finger where its nail lies: its middle, the way of the finger, and the way the nail faces. */
    const nails = fingers.map((j) => {
      const a = new THREE.Vector3(...j[2]!), b = new THREE.Vector3(...j[3]!), way = b.clone().sub(a).normalize();
      const face = new THREE.Vector3(0, 0, -1).addScaledVector(way, way.z).normalize();
      return { at: b.clone().addScaledVector(face, 0.0046 * lean).addScaledVector(way, long * 0.22), way, face, side: new THREE.Vector3().crossVectors(way, face) };
    });
    const nail = (x: number, y: number, z: number): number => {
      let d = 1;
      for (const n of nails) {
        const px = x - n.at.x, py = y - n.at.y, pz = z - n.at.z;
        const l = px * n.way.x + py * n.way.y + pz * n.way.z, w = px * n.side.x + py * n.side.y + pz * n.side.z, h = px * n.face.x + py * n.face.y + pz * n.face.z;
        // Bent across, and hooked at the end.
        d = Math.min(d, egg(l, w, h + 26 * w * w + (dead ? 9 : 5) * Math.max(0, l) ** 2, 0, 0, 0, long * 0.62, 0.0052 * (1 - 0.3 * step(0, long, l)), 0.0011));
      }
      return d;
    };
    const joint = (x: number, y: number, z: number): number => Math.min(...fingers.flatMap((j) => [1, 2].map((i) => Math.hypot(x - j[i]![0], y - j[i]![1], z - j[i]![2]))));
    const f: Sdf = (x, y, z) => {
      const back = z < 0.02 ? 1 : 0;
      let d = egg(x, y, z, 0.001, -0.046, 0, 0.039 * (dead ? 0.94 : 1), 0.05, 0.0165 * lean);
      d = smin(d, rod(x, y, z, 0, 0.06, -0.004, 0.0245 * lean, 0, -0.01, 0, 0.022 * lean), 0.03);
      d = smin(d, egg(x, y, z, 0.026, -0.03, 0.012, 0.016 * lean, 0.03, 0.013 * lean), 0.016);
      for (const j of fingers)
        for (let s = 0; s < 3; s++) {
          const a = j[s]!, b = j[s + 1]!, q = (0.0092 - s * 0.0012) * lean;
          d = smin(d, rod(x, y, z, ...a, q, ...b, s === 2 ? 0.0054 * lean : q - 0.0012), 0.006);
          if (s < 2) d = smin(d, ball(x, y, z, b[0], b[1], b[2] - 0.0012, q + (dead ? 0.0021 : 0.0007)), 0.0045);
          if (s === 0) d = smin(d, ball(x, y, z, a[0], a[1] - 0.002, a[2] - 0.0045, 0.0092 * (dead ? 0.95 : 1)), 0.009);
        }
      // Tendons from the wrist to each finger, and the veins across them.
      for (const j of fingers.slice(0, 4)) d = smin(d, rod(x, y, z, j[0]![0] * 0.35, 0.0, -0.0145 * lean, 0.0022, j[0]![0], j[0]![1], -0.0085 * lean, 0.003), dead ? 0.005 : 0.0085);
      const vein = lines(x * 46 + 2, y * 24, 1.7, 0.16) * step(-0.09, -0.06, y) * back;
      // The skin is folded over every joint.
      const over = step(0.012, 0.003, joint(x, y, z)) * Math.max(0, Math.sin(y * 2600 + 2.5 * noise(x * 300, y * 90, z * 90)));
      return Math.min(d - vein * 0.0011 + over * 0.0005 + 0.0004 * rough(x * 150, y * 150, z * 150), nail(x, y, z));
    };
    shape = named(dead ? 'hand-dead' : 'hand', () => sculpt(f, [-0.058, -0.25, -0.036], [0.085, 0.07, 0.09], 0.0021, (x, y, z) => {
      if (nail(x, y, z) < 0.0004) return blend(dead ? [0.13, 0.085, 0.045] : [0.33, 0.25, 0.16], [0.05, 0.035, 0.025], step(0.1, 0.7, noise(x * 400, y * 120, z * 400)) * 0.7);
      const red = step(0.013, 0.003, joint(x, y, z)), vein = lines(x * 46 + 2, y * 24, 1.7, 0.14) * step(-0.09, -0.06, y) * (z < 0.01 ? 1 : 0);
      let c = dead ? blend([0.2, 0.135, 0.083], [0.075, 0.05, 0.034], 0.5 + 0.6 * rough(x * 40, y * 40, z * 40)) : blend([0.46, 0.35, 0.27], [0.32, 0.225, 0.17], 0.5 + 0.6 * rough(x * 44, y * 44, z * 44));
      c = blend(c, dead ? [0.27, 0.19, 0.12] : [0.42, 0.21, 0.155], red * 0.55);
      c = blend(c, dead ? [0.07, 0.045, 0.03] : [0.2, 0.19, 0.2], vein * 0.4);
      // Earth in the creases and round the nails.
      c = blend(c, [0.05, 0.035, 0.025], step(0.004, 0.0008, nail(x, y, z)) * 0.8);
      return blend(c, [0.07, 0.048, 0.034], (0.35 + 0.65 * step(-0.14, -0.2, y)) * step(-0.05, 0.5, rough(x * 70, y * 70 + 3, z * 70)) * 0.75);
    }, 0.007));
    handShapes.set(dead, shape);
  }
  const made = mesh(shape, m);
  if (left) made.scale.x = -1;
  return made;
};

const GOAT: Rgb = [0.0625, 0.061, 0.079];
const goatHead = (m: THREE.Material): Head => {
  const head = new THREE.Group();
  const horn = (s: number): Rgb[] => Array.from({ length: 12 }, (_, i) => {
    const u = i / 11;
    return [s * (0.036 + 0.05 * u + 0.15 * u * u), 0.128 + 0.31 * u - 0.05 * u * u, -0.012 - 0.24 * u * u + 0.03 * Math.sin(u * 6)] as Rgb;
  });
  const horns = [horn(-1), horn(1)];
  const hornAt: Sdf = (x, y, z) => {
    if (y < 0.08) return 1;
    let d = 1, along = 0;
    for (const h of horns)
      for (let i = 0; i < 11; i++) {
        const q = 0.0315 * (1 - i / 11.8) ** 0.8, q2 = 0.0315 * (1 - (i + 1) / 11.8) ** 0.8, e = rod(x, y, z, ...h[i]!, q, ...h[i + 1]!, q2);
        if (e < d) along = i + Math.min(1, Math.max(0, (y - h[i]![1]) / (h[i + 1]![1] - h[i]![1])));
        d = smin(d, e, 0.008);
      }
    // Rings of growth, close together at the root, chipped.
    const ring = Math.abs(Math.sin(along * 4.3 + 0.7 * noise(x * 30, y * 20, z * 30)));
    return d + 0.0034 * (1 - ring) ** 2 * step(11, 5, along) + 0.0009 * noise(x * 160, y * 34, z * 160) + 0.0012 * lines(x * 70, y * 12, z * 70, 0.1);
  };
  const skull: Sdf = (x, y, z) => {
    const a = Math.abs(x);
    let d = egg(x, y, z, 0, 0.064, -0.008, 0.077, 0.092, 0.102);
    d = smin(d, rod(x, y, z, 0, 0.02, 0.055, 0.066, 0, -0.098, 0.212, 0.036), 0.05);
    d = smin(d, rod(x, y, z, 0, 0.074, 0.093, 0.028, 0, -0.052, 0.222, 0.0235), 0.03);
    d = smin(d, egg(a, y, z, 0.05, -0.012, 0.045, 0.028, 0.055, 0.055), 0.035);
    d = smin(d, egg(x, y, z, 0, -0.106, 0.235, 0.0385, 0.031, 0.034), 0.022);
    d = smin(d, egg(a, y, z, 0.02, -0.122, 0.236, 0.021, 0.0165, 0.029), 0.012);
    d = smin(d, rod(a, y, z, 0.028, 0.106, 0.092, 0.017, 0.08, 0.09, 0.052, 0.017), 0.02);
    d = smin(d, rod(a, y, z, 0.062, 0.022, 0.098, 0.012, 0.038, -0.05, 0.165, 0.009), 0.022);
    // The groove below the inner corner of the eye, the nostrils, the split lip.
    d = smax(d, -rod(a, y, z, 0.043, 0.047, 0.118, 0.0035, 0.036, -0.002, 0.156, 0.002), 0.008);
    d = smax(d, -rod(a, y, z, 0.0155, -0.092, 0.271, 0.0052, 0.0285, -0.0855, 0.252, 0.0034), 0.005);
    d = smax(d, -rod(x, y, z, 0, -0.1, 0.274, 0.0016, 0, -0.135, 0.264, 0.0022), 0.005);
    d = smax(d, -egg(x, y, z, 0, -0.147, 0.12, 0.043, 0.03, 0.12), 0.008);
    d = socket(d, a, y, z, GOAT, 0.0188, 1.3, 1.02, 0.5);
    // Ears like leaves, hollow in front.
    const ex = a - 0.075, ey = y - 0.072 + ex * 0.62, ez = z + 0.022;
    d = smin(d, smax(egg(ex, ey, ez, 0.085, 0, 0, 0.095, 0.027, 0.0125), -egg(ex, ey, ez, 0.095, 0, 0.011, 0.078, 0.018, 0.0095), 0.004), 0.014);
    return d + 0.0011 * rough(x * 40, y * 40, z * 40) + 0.0009 * lines(x * 60, y * 90, z * 60, 0.12) * step(0.19, 0.23, z);
  };
  const face: Sdf = (x, y, z) => smin(skull(x, y, z), hornAt(x, y, z), 0.01);
  const nose = (x: number, y: number, z: number): number => step(0.228, 0.254, z + 0.12 * (y + 0.1) - 0.1 * Math.abs(x));
  head.add(mesh(sculpt(face, [-0.27, -0.2, -0.3], [0.27, 0.43, 0.29], 0.0036, (x, y, z) => {
    if (hornAt(x, y, z) < skull(x, y, z)) return blend(blend([0.24, 0.175, 0.11], [0.09, 0.065, 0.045], 0.5 + 0.6 * rough(x * 60, y * 16, z * 60)), [0.045, 0.035, 0.03], step(0.24, 0.42, y));
    let c = blend([0.1, 0.066, 0.05], [0.045, 0.03, 0.025], 0.5 + 0.5 * rough(x * 40, y * 40, z * 40));
    c = blend(c, blend([0.075, 0.046, 0.042], [0.19, 0.095, 0.08], step(0.1, 0.5, rough(x * 34 + 2, y * 34, z * 34))), nose(x, y, z));
    return blend(c, [0.2, 0.05, 0.045], step(-0.122, -0.134, y) * step(0.05, 0.12, z) * 0.7);
  }, 0.016), snout));
  const hide = (head.children[0] as THREE.Mesh).geometry;
  const lids = (x: number, y: number, z: number): number => Math.hypot(Math.abs(x) - 0.0715, (y - 0.061) * 1.15, z - 0.0955);
  // Dark, with a pale line from the horns past each eye to the mouth, as goats have.
  const tone = (x: number, y: number, z: number): number => {
    const line = Math.abs(Math.abs(x) - 0.04 + 0.12 * (0.07 - y) - 0.006 * noise(y * 30, z * 30, 1));
    return 0.62 + 1.5 * step(0.017, 0.006, line) * step(0.02, 0.07, z) + 1.1 * step(0.2, 0.235, z) + 0.5 * step(0.12, 0.2, Math.abs(x)) + 0.25 * noise(x * 14, y * 14, z * 14);
  };
  const clear = (x: number, y: number, z: number): boolean => hornAt(x, y, z) > 0.005 && lids(x, y, z) > 0.0235 && !(y < -0.126 && z > 0.05) && nose(x, y, z) < 0.35;
  head.add(furred(hide, { count: 74000, length: 0.0135, width: 0.0003, fall: 0.3, lie: 1.9, out: 0.75, tuft: 0.55, tone, colors: [[0.045, 0.032, 0.024], [0.2, 0.145, 0.1]], keep: (x, y, z) => clear(x, y, z) }));
  head.add(furred(hide, { count: 16000, length: 0.034, width: 0.00036, fall: 0.6, lie: 1.4, out: 0.7, tuft: 0.8, tone, colors: [[0.045, 0.032, 0.024], [0.22, 0.165, 0.115]],
    keep: (x, y, z) => clear(x, y, z) && (z < 0.035 || y < -0.03 && z < 0.1) && Math.abs(x) < 0.088 }));
  head.add(furred(hide, { count: 8000, length: 0.115, width: 0.0005, fall: 0.8, lie: 0.8, tuft: 0.9, curl: 0.6, colors: [[0.04, 0.028, 0.022], [0.26, 0.2, 0.145]], cast: true,
    keep: (x, y, z) => hornAt(x, y, z) > 0.006 && ((Math.abs(x) < 0.05 && y > 0.125 && z < 0.085) || (y < -0.06 && z < 0.09 && z > -0.02)) }));
  const lid = eyesIn(head, m, GOAT, 0.0182, { skin: (x, y, z) => blend([0.1, 0.062, 0.048], [0.05, 0.032, 0.026], 0.5 + 0.5 * noise(x * 120, y * 260, z * 120)), upper: 0.52, lower: 0.5, turn: 0.42, slant: -0.1,
    lash: (g) => furred(g, { count: 5200, length: 0.42, width: 0.012, fall: 0.1, lie: -0.25, out: 1, tuft: 0, curl: 0.15, colors: [[0.03, 0.022, 0.016], [0.13, 0.1, 0.07]], keep: (x, y, z) => { const rim = 0.52 * (1 - 0.72 * x * x); return y * Math.cos(rim) - z * Math.sin(rim) < 0.03 && z > 0.45 && Math.hypot(x, y, z) > 1.1; } }) });
  // Above only two rows at the back, as in all goats; but here somebody has added to them.
  head.add(row([-3, -2, -1, 0, 1, 2, 3].map((i) => ({ at: [i * 0.0085, -0.1295 - 0.0006 * i * i, 0.254 - 0.0019 * i * i], turn: -i * 0.22, wide: 0.0082, high: 0.0125 + 0.002 * noise(i * 3, 1, 2), deep: 0.006, sharp: 0, tilt: 0.12 * noise(i * 5, 2, 2) })), false, 1));

  const jaw = new THREE.Group();
  jaw.position.set(0, -0.045, 0.03);
  const chin: Sdf = (x, y, z) => {
    const a = Math.abs(x);
    let d = rod(a, y, z, 0.034, -0.03, 0.0, 0.026, 0.014, -0.106, 0.165, 0.0175);
    d = smin(d, egg(x, y, z, 0, -0.112, 0.182, 0.026, 0.0165, 0.024), 0.014);
    d = smin(d, egg(x, y, z, 0, -0.093, 0.09, 0.028, 0.016, 0.085), 0.02);
    d = smax(d, -egg(x, y, z, 0, -0.068, 0.13, 0.0165, 0.018, 0.075), 0.006);
    d = smin(d, egg(x, y, z, 0, -0.08, 0.122, 0.0135, 0.0065, 0.055), 0.004);
    return d + 0.001 * rough(x * 40, y * 40, z * 40);
  };
  jaw.add(mesh(sculpt(chin, [-0.075, -0.15, -0.06], [0.075, 0.02, 0.22], 0.0034, (x, y, z) => {
    const c = blend([0.1, 0.066, 0.05], [0.045, 0.03, 0.025], 0.5 + 0.5 * rough(x * 40, y * 40, z * 40));
    return blend(c, [0.26, 0.075, 0.062], step(0.026, 0.017, Math.abs(x)) * step(-0.1, -0.09, y) * step(0.02, 0.06, z));
  }, 0.016), snout));
  const under = (jaw.children[0] as THREE.Mesh).geometry;
  jaw.add(furred(under, { count: 12000, length: 0.013, width: 0.0003, fall: 0.4, lie: 1.6, out: 0.75, colors: [[0.06, 0.045, 0.034], [0.24, 0.18, 0.125]], keep: (x, y, z) => y < -0.1 || Math.abs(x) > 0.029 || z < 0 }));
  jaw.add(furred(under, { count: 4200, length: 0.19, width: 0.00042, fall: 0.9, lie: 0.9, out: 0.4, tuft: 1, curl: 0.7, colors: [[0.07, 0.052, 0.04], [0.36, 0.28, 0.21]], cast: true, keep: (x, y, z) => y < -0.112 && z > 0.1 && Math.abs(x) < 0.024 }));
  jaw.add(row([-3, -2, -1, 0, 1, 2, 3].map((i) => ({ at: [i * 0.0074, -0.0985 + 0.0004 * i * i, 0.199 - 0.0018 * i * i], turn: -i * 0.22, wide: 0.0076, high: 0.0145 + 0.002 * noise(i * 3, 7, 2), deep: 0.0055, sharp: 0, tilt: 0.1 * noise(i * 5, 4, 2) })), true, 1));
  head.add(jaw);
  return { head, jaw, lids: lid };
};

const BEAR: Rgb = [0.0525, 0.07, 0.1175];
const bearHead = (m: THREE.Material): Head => {
  const head = new THREE.Group();
  const nose = (x: number, y: number, z: number): number => egg(x, y, z, 0, 0.0185, 0.27, 0.0265, 0.0195, 0.0185);
  // The lip is drawn up over the fangs.
  const lift = (a: number, z: number): number => 0.016 * step(0.12, 0.2, z) * step(0.0, 0.025, a);
  const skull: Sdf = (x, y, z) => {
    const a = Math.abs(x);
    let d = egg(x, y, z, 0, 0.052, -0.03, 0.118, 0.11, 0.122);
    d = smin(d, egg(x, y, z, 0, 0.088, 0.045, 0.078, 0.056, 0.068), 0.055);
    d = smin(d, rod(x, y, z, 0, 0.024, 0.085, 0.064, 0, 0.0, 0.228, 0.0425), 0.045);
    d = smin(d, egg(a, y, z, 0.084, -0.002, 0.02, 0.044, 0.06, 0.066), 0.05);
    d = smin(d, rod(a, y, z, 0.02, 0.101, 0.112, 0.0165, 0.074, 0.094, 0.082, 0.0165), 0.024);
    d = smin(d, nose(x, y, z), 0.009);
    d = smin(d, rod(a, y - lift(a, z), z, 0.018, -0.034, 0.252, 0.0125, 0.05, -0.036, 0.12, 0.0155), 0.016);
    d = smax(d, -egg(x, y - 0.6 * lift(a, z), z, 0, -0.064, 0.165, 0.045, 0.034, 0.108), 0.009);
    d = smax(d, -rod(a, y, z, 0.0105, 0.0165, 0.288, 0.0062, 0.0215, 0.0105, 0.279, 0.003), 0.004);
    d = smax(d, -rod(x, y, z, 0, 0.012, 0.29, 0.0013, 0, -0.03, 0.272, 0.0018), 0.004);
    d = socket(d, a, y, z, BEAR, 0.0136, 1.28, 1.02, 0.22);
    const ex = a - 0.092, ey = y - 0.15, ez = z + 0.05 - 0.3 * (a - 0.092);
    d = smin(d, smax(egg(ex, ey, ez, 0, 0, 0, 0.036, 0.038, 0.016), -egg(ex, ey, ez, 0, 0.004, 0.014, 0.025, 0.027, 0.013), 0.006), 0.016);
    // A snarl: the skin of the nose thrown into folds, that run up between the eyes.
    const fold = Math.max(0, Math.sin(z * 235 + a * 95 + 1.6 * noise(x * 26, y * 26, z * 26))) ** 1.5;
    d -= 0.0036 * fold * step(0.108, 0.135, z) * step(0.25, 0.225, z) * step(0.0, 0.028, y - 0.1 * a);
    d -= 0.004 * Math.max(0, Math.cos(x * 300)) * step(0.075, 0.095, y) * step(0.03, 0.02, a) * step(0.075, 0.11, z);
    return d + 0.0014 * rough(x * 36, y * 36, z * 36) + 0.0005 * lines(x * 150, y * 150, z * 150, 0.14) * step(0.02, 0.0, nose(x, y, z));
  };
  const gum = (x: number, y: number, z: number): number => step(-0.022, -0.034, y - lift(Math.abs(x), z)) * step(0.06, 0.1, z) * step(0.054, 0.044, Math.abs(x));
  head.add(mesh(sculpt(skull, [-0.15, -0.085, -0.165], [0.15, 0.2, 0.3], 0.0034, (x, y, z) => {
    if (nose(x, y, z) < 0.004) return blend([0.05, 0.04, 0.038], [0.022, 0.018, 0.017], 0.5 + 0.5 * noise(x * 200, y * 200, z * 200));
    const c = blend([0.085, 0.052, 0.036], [0.035, 0.023, 0.018], 0.5 + 0.5 * rough(x * 30, y * 30, z * 30));
    return blend(c, blend([0.3, 0.085, 0.07], [0.08, 0.025, 0.024], step(0, 0.5, rough(x * 45, y * 45, z * 45))), gum(x, y, z));
  }, 0.018), snout));
  const pelt = (head.children[0] as THREE.Mesh).geometry;
  const by = (x: number, y: number, z: number): number => Math.hypot(Math.abs(x) - 0.0555, (y - 0.07) * 1.1, z - 0.13);
  // Lighter on the muzzle, dark round the eyes, grey at the tips.
  const tone = (x: number, y: number, z: number): number => 0.75 + 0.75 * step(0.12, 0.17, z) - 0.42 * step(0.05, 0.028, by(x, y, z)) + 0.3 * noise(x * 12, y * 12, z * 12) + 0.35 * step(0.12, 0.17, y);
  const clear = (x: number, y: number, z: number): boolean => nose(x, y, z) > 0.007 && gum(x, y, z) < 0.3 && by(x, y, z) > 0.0185;
  head.add(furred(pelt, { count: 40000, length: 0.0095, width: 0.00032, fall: 0.25, lie: 1.8, out: 0.7, tuft: 0.6, tone, colors: [[0.05, 0.03, 0.02], [0.2, 0.125, 0.075]], keep: (x, y, z) => clear(x, y, z) && z > 0.075 }));
  head.add(furred(pelt, { count: 52000, length: 0.038, width: 0.0004, fall: 0.45, lie: 1.3, out: 0.7, tuft: 0.9, curl: 0.5, tone, colors: [[0.03, 0.019, 0.013], [0.2, 0.125, 0.075]], keep: (x, y, z) => clear(x, y, z) && z < 0.1 && by(x, y, z) > 0.034 }));
  head.add(furred(pelt, { count: 9000, length: 0.085, width: 0.00046, fall: 0.6, lie: 1.1, tuft: 1, curl: 0.5, tone, colors: [[0.03, 0.019, 0.013], [0.21, 0.135, 0.085]], cast: true, keep: (x, y, z) => z < 0.03 && (y < 0.03 || y > 0.12) }));
  const lids = eyesIn(head, m, BEAR, 0.0132, { skin: (x, y, z) => blend([0.075, 0.045, 0.035], [0.035, 0.022, 0.018], 0.5 + 0.5 * noise(x * 150, y * 300, z * 150)), upper: 0.4, lower: 0.42, turn: 0.18, slant: 0.2 });
  const fangs = (y: number, up: boolean, z0: number, narrow: number): THREE.Mesh => row([-1, 1].flatMap((s): Tooth[] => [
    ...[0, 1, 2].map((i): Tooth => ({ at: [s * (0.0042 + i * 0.0083) * narrow, y, z0 - 0.0012 * i * i], turn: s * i * 0.16, wide: 0.0082 * narrow, high: 0.011 + i * 0.002, deep: 0.007, sharp: 0, tilt: 0.12 * noise(i, s, 3) })),
    { at: [s * 0.0325 * narrow, y + (up ? -0.002 : 0.004), z0 - 0.013], turn: s * 0.5, wide: 0.0148, high: 0.037, deep: 0.0165, sharp: 1, tilt: -s * 0.22 },
    ...[0, 1, 2, 3].map((i): Tooth => ({ at: [s * (0.0365 + i * 0.0015) * narrow, y - (up ? 0.002 : -0.002) * i, z0 - 0.034 - i * 0.0165], turn: s * 1.45, wide: 0.0165, high: 0.011 + i * 0.0018, deep: 0.009, sharp: 0.55 })),
  ]), up, 0.85);
  head.add(fangs(-0.031, false, 0.2505, 1));
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.02, 0);
  jaw.add(mesh(sculpt((x, y, z) => {
    const a = Math.abs(x);
    let d = rod(a, y, z, 0.066, -0.02, 0.02, 0.03, 0.026, -0.072, 0.2, 0.0175);
    d = smin(d, egg(x, y, z, 0, -0.074, 0.222, 0.0295, 0.0175, 0.022), 0.014);
    d = smin(d, egg(x, y, z, 0, -0.077, 0.115, 0.04, 0.019, 0.11), 0.026);
    d = smax(d, -egg(x, y, z, 0, -0.045, 0.13, 0.0265, 0.021, 0.098), 0.008);
    // The tongue, arched, with a groove.
    d = smin(d, egg(x, y - 0.35 * (z - 0.13) * (0.2 - z) * 4, z, 0, -0.058, 0.13, 0.0205, 0.009, 0.078) + 0.0022 * step(0.004, 0, a), 0.004);
    return d + 0.0013 * rough(x * 36, y * 36, z * 36);
  }, [-0.115, -0.115, -0.04], [0.115, 0.03, 0.26], 0.0036, (x, y, z) => {
    const c = blend([0.085, 0.052, 0.036], [0.035, 0.023, 0.018], 0.5 + 0.5 * rough(x * 30, y * 30, z * 30));
    return blend(c, blend([0.34, 0.1, 0.085], [0.16, 0.045, 0.045], 0.5 + 0.5 * noise(x * 180, y * 180, z * 180)), step(0.036, 0.026, Math.abs(x)) * step(-0.076, -0.064, y) * step(0.015, 0.05, z) * step(0.24, 0.225, z));
  }, 0.018), snout));
  const low = (jaw.children[0] as THREE.Mesh).geometry;
  jaw.add(furred(low, { count: 16000, length: 0.014, width: 0.00034, fall: 0.4, lie: 1.5, out: 0.7, tuft: 0.6, colors: [[0.045, 0.028, 0.019], [0.2, 0.125, 0.075]], keep: (x, y, z) => y < -0.074 || Math.abs(x) > 0.043 || z < 0.03 }));
  jaw.add(furred(low, { count: 6000, length: 0.06, width: 0.00042, fall: 0.7, lie: 1, tuft: 1, colors: [[0.03, 0.019, 0.013], [0.2, 0.125, 0.075]], cast: true, keep: (_x, y, z) => y < -0.07 && z < 0.13 }));
  jaw.add(fangs(-0.0665, true, 0.2275, 0.86));
  head.add(jaw);
  return { head, jaw, lids };
};

/** A sack over a head: sewn flat, pulled on, tied at the neck, with two holes torn for the eyes. `on`: its shoulders. */
const sackHead = (m: THREE.Material, seed: number, on: Sdf): Head => {
  const head = new THREE.Group();
  const pale = (x: number, y: number, z: number): Rgb => {
    const c = blend([0.4, 0.27, 0.205], [0.24, 0.15, 0.12], 0.5 + 0.6 * rough(x * 40 + seed, y * 40, z * 40));
    return blend(c, [0.16, 0.075, 0.075], step(0.027, 0.014, Math.hypot(Math.abs(x) - EYE[0], (y - EYE[1]) * 1.2)) * 0.7);
  };
  // What there is to see of the face: the part round the eyes.
  head.add(mesh(sculpt((x, y, z) => socket(under(x, y, z), Math.abs(x), y, z, EYE, 0.0121, 1.3, 1) + 0.0005 * lines(x * 90, y * 160, z * 90, 0.14) + 0.0004 * rough(x * 120, y * 120, z * 120),
    [-0.064, 0.002, 0.03], [0.064, 0.07, 0.112], 0.002, pale, 0.01), lidSkin));
  const lids = eyesIn(head, m, EYE, 0.0121, { skin: pale, upper: 0.5, lower: 0.4, slant: 0.06 });

  const around = 176, down = 128, tie = 0.625, mouth = 0.4, long = 0.44;
  let sheet: Sheet | null = null;
  const hole = (x: number, y: number, z: number): number => {
    if (z < 0.03) return -1;
    const s = x > 0 ? 1 : -1, px = (Math.abs(x) - EYE[0]) / (s > 0 ? 0.0205 : 0.0185), py = (y - EYE[1] + s * 0.001 + 0.12 * px * 0.01) / (s > 0 ? 0.0128 : 0.0145);
    return 1 - Math.hypot(px, py) + 0.24 * noise(x * 190 + seed, y * 190, 1);
  };
  const bag = drape(() => {
    const s = weave(around, down, (u, v) => {
      const a = u * Math.PI * 2, t = step(0, 0.4, v);
      return [Math.sin(a) * lerp(0.17, 0.122, t), 0.262 - v * long, Math.cos(a) * lerp(0.006, 0.128, t) - 0.004];
    }, [0.71, long], true);
    // The mouth is sewn up tight.
    const flat = s.rest!, at = (i: number): number => { const u = (i % around) / around, v = Math.floor(i / around) / (down - 1), x = (u > 0.5 ? u - 1 : u) * 0.71; return step(0.066, 0.056, Math.abs(x)) * step(0.02, 0.008, Math.abs(v - mouth - 0.012 * Math.sin(x * 60 + seed)) * long); };
    s.rest = (a, b) => flat(a, b) * (1 - 0.5 * Math.min(at(a), at(b)));
    hang(s, { body: (x, y, z) => Math.min(under(x, y, z), rod(x, y, z, 0, -0.04, -0.012, 0.046, 0, -0.28, -0.03, 0.046), Math.max(on(x, y, z) - 0.012, y + 0.165)), fine: 0.005, thick: 0.0035, seconds: 1.9, rub: 0.4, stiff: 0.06,
      tie: (p, u) => {
        // The bottom of the sack, now on top, is sewn shut.
        for (let i = 0; i < around; i++) {
          const a = i * 3, b = (((around / 2 - i) % around + around) % around) * 3;
          for (let c = 0; c < 3; c++) p[a + c] = p[b + c] = (p[a + c]! + p[b + c]!) / 2;
        }
        const wide = 0.057 + 0.07 * (1 - step(0.02, 0.45, u));
        for (let j = Math.round((tie - 0.016) * (down - 1)); j <= Math.round((tie + 0.016) * (down - 1)); j++)
          for (let i = 0; i < around; i++) {
            const q = (j * around + i) * 3, y = -0.1 - (j / (down - 1) - tie) * long, l = Math.hypot(p[q]!, p[q + 2]! + 0.012) / wide;
            if (l > 1) { p[q]! /= l; p[q + 2] = (p[q + 2]! + 0.012) / l - 0.012; }
            p[q + 1]! += (y - p[q + 1]!) * 0.15 * step(0.1, 0.4, u);
          }
      } });
    sheet = s;
    return finish(s, (x, y, z) => {
      let c = blend([0.31, 0.23, 0.14], [0.19, 0.135, 0.082], 0.5 + 0.6 * rough(x * 9 + seed, y * 9, z * 9));
      const wet = rough(x * 8 + seed * 2, y * 7, z * 8);
      c = blend(c, [0.13, 0.09, 0.055], step(0.08, 0.35, wet) * 0.8);
      c = blend(c, [0.09, 0.055, 0.034], step(0.04, 0, Math.abs(wet - 0.09)) * 0.5);
      if (z > 0.02) {
        c = blend(c, [0.07, 0.045, 0.032], step(-1.3, -0.05, hole(x, y, z)) * 0.75);
        // Something has run out of the mouth, and dried.
        const run = Math.abs(x - 0.012 * Math.sin(y * 70 + seed)) + 0.012 * noise(x * 80, y * 20, 3);
        c = blend(c, [0.11, 0.022, 0.014], Math.max(step(0.02, 0.004, Math.abs(y + 0.036)) * step(0.05, 0.03, Math.abs(x)), step(0.03, 0.008, run) * step(-0.03, -0.045, y)) * step(-0.35, 0.2, rough(x * 40, y * 26, z * 40)) * 0.85);
      }
      return c;
    }, { smooth: 1, depth: 0.9, cut: hole });
  });
  head.add(mesh(bag, burlap));
  // Thread, through the cloth and over the mouth.
  head.add(mesh(sculpt((x, y, z) => {
    const p = sheet!.p, spot = (px: number, v: number, off: number): Rgb => {
      const i = ((Math.round((px / 0.71) * around) % around) + around) % around, q = (Math.round(v * (down - 1)) * around + i) * 3;
      return [p[q]!, p[q + 1]!, p[q + 2]! + off];
    };
    stitches ??= Array.from({ length: 11 }, (_, k) => {
      const px = (k - 5) * 0.0118, v = mouth + 0.012 * Math.sin(px * 60 + seed), high = 0.019 + 0.006 * noise(k * 3, seed, 1), lean = 0.004 * noise(k * 5, seed, 7);
      return [spot(px - lean, v - high, -0.0005), spot(px, v, 0.0036), spot(px + lean + 0.002, v + high, -0.0005)] as [Rgb, Rgb, Rgb];
    });
    let d = 1;
    for (const [a, b, c] of stitches) d = Math.min(d, rod(x, y, z, ...a, 0.0011, ...b, 0.0014), rod(x, y, z, ...b, 0.0014, ...c, 0.0011));
    for (let k = 0; k < 10; k++) d = Math.min(d, rod(x, y, z, ...stitches[k]![1], 0.0011, ...stitches[k + 1]![1], 0.0011));
    return d + 0.0002 * Math.sin((x + y * 0.8) * 2600);
  }, [-0.075, -0.085, 0.02], [0.075, 0.015, 0.14], 0.0011, () => [0.05, 0.036, 0.028], 0.004), cord));
  stitches = null;
  head.add(furred(bag, { count: 26000, length: 0.013, width: 0.00013, fall: 0.35, lie: 0.3, out: 0.5, tuft: 0, curl: 1, rough: 0.9, colors: [[0.2, 0.15, 0.09], [0.52, 0.41, 0.27]], keep: (x, y, z) => hole(x, y, z) > -0.22 }));
  head.add(furred(bag, { count: 2600, length: 0.008, width: 0.0001, fall: 0.2, lie: 0.5, tuft: 0, curl: 1, rough: 0.9, colors: [[0.14, 0.1, 0.06], [0.42, 0.33, 0.21]] }));
  const string = tied(0.0635, 0.0635, 0.0052, 0.1, 0.5, hemp);
  string.position.set(0, -0.1, -0.012);
  head.add(string);
  return { head, jaw: null, lids };
};
let stitches: [Rgb, Rgb, Rgb][] | null = null;

const scythe = (): THREE.Group => {
  const made = new THREE.Group();
  const pole = mesh(sculpt((x, y, z) => rod(x, y, z, 0, 0.02, 0, 0.016, 0.03, 2.15, 0, 0.013) + 0.002 * noise(x * 30, y * 6, z * 30),
    [-0.05, 0, -0.05], [0.09, 2.2, 0.05], 0.009, () => [0.16, 0.1, 0.055], 0.02), carved);
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.02);
  shape.bezierCurveTo(-0.25, 0.09, -0.55, 0.02, -0.78, -0.3);
  shape.bezierCurveTo(-0.55, -0.06, -0.28, 0.0, 0, -0.055);
  const blade = mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.004, bevelSize: 0.003, bevelThickness: 0.002, bevelSegments: 1 }),
    new THREE.MeshStandardMaterial({ color: 0x4c4742, metalness: 0.9, roughness: 0.42 }));
  blade.position.set(0.03, 2.1, 0);
  made.add(pole, blade);
  return made;
};

/** The carolers' star, a paper lantern on a pole. */
const star = (): THREE.Group => {
  const made = new THREE.Group();
  const shape = new THREE.Shape();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, r = i % 2 ? 0.115 : 0.27;
    if (i) shape.lineTo(Math.sin(a) * r, Math.cos(a) * r);
    else shape.moveTo(0, r);
  }
  const paper = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelSize: 0.02, bevelThickness: 0.03, bevelSegments: 2 }),
    new THREE.MeshStandardMaterial({ color: 0x7a3a18, emissive: 0xff7a1e, emissiveIntensity: 1.5, roughness: 0.9 }));
  paper.name = 'paper';
  const pole = mesh(new THREE.CylinderGeometry(0.012, 0.014, 2.1, 8), new THREE.MeshStandardMaterial({ color: 0x2a1c10, roughness: 0.9 }));
  pole.position.y = 1.05;
  paper.position.y = 2.3;
  made.add(paper, pole);
  return made;
};

export const figure = (who: Who): Figure => named(who, () => dress(who));

const dress = (who: Who): Figure => {
  const root = new THREE.Group();
  const m = gaze(who === 'goat' ? 'goat' : who === 'death' ? 'dead' : 'human');
  const fleece: [Rgb, Rgb] = [[0.035, 0.028, 0.024], [0.13, 0.1, 0.075]];
  const spec: Record<Who, Pose & { neck: Rgb; tilt: number }> = {
    goat: { shoulder: 1.56, hem: 0.36, wide: 1.12, stoop: 0.17, seed: 1, hands: [[-0.33, 0.78, 0.2], [0.33, 0.8, 0.22]], bend: 0.05, neck: [0, 1.79, 0.25], tilt: 0.12 },
    bear: { shoulder: 1.6, hem: 0.4, wide: 1.35, stoop: 0.09, seed: 2, hands: [[-0.42, 0.8, 0.12], [0.42, 0.8, 0.12]], bend: 0.08, neck: [0, 1.76, 0.14], tilt: 0.08 },
    death: { shoulder: 1.63, hem: 0.3, wide: 0.9, stoop: 0.04, seed: 3, hands: [[-0.28, 0.82, 0.12], [0.3, 1.12, 0.26]], bend: 0.05, neck: [0, 1.85, 0.08], tilt: 0.06 },
    sack: { shoulder: 1.47, hem: 0.31, wide: 0.98, stoop: 0.03, seed: 4, hands: [[-0.28, 0.72, 0.06], [0.24, 1.0, 0.26]], bend: 0.04, neck: [0, 1.71, 0.04], tilt: 0 },
    child: { shoulder: 0.93, hem: 0.25, wide: 0.72, stoop: 0.01, seed: 5, hands: [[-0.19, 0.42, 0.04], [0.19, 0.42, 0.04]], bend: 0.02, neck: [0, 1.15, 0.02], tilt: -0.05 },
  };
  const o = spec[who];
  const tint: Record<Who, [Rgb, Rgb]> = {
    goat: [[0.04, 0.032, 0.027], [0.08, 0.06, 0.045]], bear: [[0.2, 0.13, 0.06], [0.12, 0.08, 0.04]],
    death: [[0.42, 0.39, 0.34], [0.24, 0.21, 0.17]], sack: [[0.085, 0.07, 0.06], [0.035, 0.03, 0.028]],
    child: [[0.3, 0.27, 0.23], [0.13, 0.11, 0.09]],
  };
  const worn: Paint = (x, y, z) => {
    const c = blend(tint[who][0], tint[who][1], step(-0.2, 0.6, noise(x * 5, y * 4, z * 5)));
    // Wet and dirty at the hem.
    return blend([0.04, 0.032, 0.026], c, step(0.02, 0.4 + 0.1 * noise(x * 8, 1, z * 8), y));
  };
  /** Years in the ground: rings where it was wet, and mould. */
  const shroud: Paint = (x, y, z) => {
    let c = blend(tint.death[0], tint.death[1], 0.5 + 0.6 * rough(x * 5, y * 4, z * 5));
    const wet = rough(x * 6.5 + 4, y * 6.5, z * 6.5);
    c = blend(c, [0.16, 0.105, 0.055], step(0.05, 0.2, wet) * 0.55);
    c = blend(c, [0.1, 0.06, 0.03], step(0.035, 0, Math.abs(wet - 0.06)) * 0.6);
    return blend(c, [0.035, 0.032, 0.022], step(0.3, 0.6, rough(x * 24, y * 24, z * 24)) * 0.7);
  };
  const belt = who === 'sack' ? { at: 0.93, wide: 0.176, deep: 0.135 } : who === 'child' ? { at: 0.58, wide: 0.13, deep: 0.108 } : undefined;
  const body = who === 'goat' || who === 'bear' ? robe(o, worn) : clothes(o, who === 'death' ? (x, y, z) => blend([0.05, 0.036, 0.026], shroud(x, y, z), step(0.0, 0.5 + 0.15 * noise(x * 7, 1, z * 7), y)) : worn, who === 'child' ? 0.0095 : 0.0115, belt);
  const frame = new Body(o.shoulder, o.wide, o.stoop, o.bend, o.hands);
  const sleeves = body.hasAttribute('arm');
  const dressed = mesh(body, solid({ ...woven, loose: 0.012, body: frame, sleeves }));
  dressed.customDepthMaterial = dressed.customDistanceMaterial = shade(0.012, frame, sleeves);
  dressed.frustumCulled = false;
  root.add(dressed);
  if (who === 'goat') root.add(furred(body, { count: 90000, length: 0.1, width: 0.0008, fall: 0.75, lie: 0.6, tuft: 1, curl: 1, rough: 0.7, colors: fleece, loose: 0.012, body: frame, cast: true, keep: (_x, y) => y > 0.04 }));
  if (who === 'bear') {
    const straw: [Rgb, Rgb] = [[0.5, 0.35, 0.14], [0.24, 0.15, 0.06]];
    root.add(furred(body, { count: 42000, length: 0.24, width: 0.0017, fall: 0.8, lie: 0.9, tuft: 0.7, curl: 0.12, colors: straw, loose: 0.012, body: frame, cast: true, keep: (_x, y) => y > 0.1 }));
    for (const y of [0.5, 0.95, 1.3]) {
      const wide = 0.35 - y * 0.04, tie = tied(wide, wide * 0.84, 0.013, 0.05, 0.5 + y, strawRope);
      tie.position.set(0, y, 0.09 * (y / 1.6) ** 2);
      root.add(tie);
      frame.pin(tie);
    }
  }
  if (belt) {
    const string = tied(belt.wide + 0.006, belt.deep + 0.006, 0.0085, 0.26, 0.35, hemp);
    string.position.set(0, belt.at, o.stoop * 0.3);
    root.add(string);
    frame.pin(string);
  }
  for (const s of [0, 1] as const) {
    const h = hand(s === 0, skin(frame, s), who === 'death');
    h.position.set(o.hands[s][0], o.hands[s][1] - 0.075, o.hands[s][2] + 0.005);
    h.scale.multiplyScalar(who === 'child' ? 0.8 : 1.18);
    h.rotation.set(s === 1 && (who === 'death' || who === 'sack') ? -1.2 : -0.12, 0, (s ? 1 : -1) * 0.1);
    root.add(h);
    frame.pin(h, s ? 1 : -1);
  }

  let head: THREE.Group, jaw: THREE.Object3D | null = null, lids: Lid[] = [];
  const size = who === 'goat' ? 1.18 : who === 'bear' ? 1.12 : who === 'child' ? 0.92 : who === 'death' ? 1.1 : 1.06, inside = flesh(o);
  const bust: Sdf = (x, y, z) => inside(x * size, y * size + o.neck[1], z * size + o.neck[2]) / size;
  if (who === 'goat') ({ head, jaw, lids } = goatHead(m));
  else if (who === 'bear') ({ head, jaw, lids } = bearHead(m));
  else if (who === 'death') ({ head, jaw, lids } = corpse(m, parched));
  else ({ head, lids } = sackHead(m, who === 'child' ? 9 : 2, bust));
  const hold = new THREE.Group();
  hold.position.set(...o.neck);
  hold.rotation.x = o.tilt;
  hold.scale.setScalar(size);
  hold.add(head);
  root.add(hold);
  frame.pin(hold);

  if (who === 'goat') head.add(furred(head.children[0] instanceof THREE.Mesh ? head.children[0].geometry : body, {
    count: 12000, length: 0.085, width: 0.0007, fall: 0.8, tuft: 1, curl: 1, rough: 0.7, colors: fleece, cast: true, keep: (x, y, z) => z < 0.0 && y < 0.14 && y > -0.2 && Math.abs(x) < 0.08,
  }));
  let veil: Veil | null = null;
  if (who === 'death') {
    veil = { uNow: { value: new THREE.Quaternion() }, uLate: { value: new THREE.Quaternion() } };
    // The end of the shroud, laid over its head.
    const hood = mesh(drape(() => {
      const sheet = weave(132, 96, (u, v) => [(u - 0.5) * 1.3, 0.16 - 0.1 * Math.abs(u - 0.5) + 0.006 * noise(u * 9, v * 9, 3), 0.118 - v * 0.92], [1.3, 0.92]);
      hang(sheet, { body: (x, y, z) => Math.min(egg(x, y, z, 0, 0.064, -0.016, 0.089, 0.0895, 0.108), rod(Math.abs(x), y, z, 0.026, 0.03, 0.022, 0.062, 0.02, -0.07, 0.03, 0.052), rod(x, y, z, 0, 0, -0.02, 0.07, 0, -0.2, -0.03, 0.06), bust(x, y, z) - 0.03), fine: 0.0075, thick: 0.004, seconds: 1.9, rub: 0.5, stiff: 0.02, held: (x, _y, z) => Math.hypot(x, z - 0.015) < 0.035 });
      return finish(sheet, shroud, { smooth: 2 });
    }), solid({ ...woven, loose: 0.012, veil }));
    hood.customDepthMaterial = hood.customDistanceMaterial = shade(0.012, undefined, false, veil);
    hood.frustumCulled = false;
    hold.add(hood);
    const s = scythe();
    s.position.set(0.34, 0, 0.34);
    s.rotation.y = -0.25;
    s.name = 'prop';
    root.add(s);
    frame.pin(s, 1);
  }
  if (who === 'sack') {
    const s = star();
    s.position.set(0.27, 0, 0.31);
    s.name = 'prop';
    root.add(s);
    frame.pin(s, 1);
  }
  if (who === 'death') frame.slow = 3.2;
  const balls: THREE.Object3D[] = [];
  head.traverse((e) => { if (e.name === 'eye') balls.push(e); });
  const skull = new THREE.Group();
  skull.add(...head.children);
  head.add(skull);
  return { who, root, head, jaw, eyes: m, balls, height: o.neck[1], skull, body: frame, prop: root.getObjectByName('prop') ?? null, lids, veil };
};

/** Your own hand, round the candle's dish, and the sleeve behind it. */
export const grip = (): THREE.Group => named('grip', () => {
  const made = new THREE.Group();
  const bones: Rgb[][] = [0, 1, 2, 3].map((i) => {
    const z = -0.028 + i * 0.0185, s = [0.004, 0, 0.004, 0.014][i]!;
    return [[0.112, -0.004, z], [0.079 + s, -0.0215, z - 0.002], [0.044 + s, -0.0225, z - 0.003], [0.021 + s, -0.016, z - 0.003]] as Rgb[];
  });
  const thumb: Rgb[] = [[0.126, 0.004, 0.028], [0.113, 0.028, 0.021], [0.09, 0.038, 0.011], [0.069, 0.035, 0.003]];
  const f: Sdf = (x, y, z) => {
    let d = egg(x, y, z, 0.128, -0.009, 0.004, 0.034, 0.0165, 0.044);
    d = smin(d, rod(x, y, z, 0.132, -0.004, 0.012, 0.019, 0.124, 0.012, 0.026, 0.0165), 0.022);
    d = smin(d, rod(x, y, z, 0.14, -0.014, 0.016, 0.0245, 0.178, -0.07, 0.068, 0.0235), 0.04);
    for (const j of bones)
      for (let s = 0; s < 3; s++) {
        const r = 0.0098 - s * 0.0007;
        d = smin(d, rod(x, y, z, ...j[s]!, r, ...j[s + 1]!, r - 0.0007), s ? 0.004 : 0.016);
      }
    for (let s = 0; s < 3; s++) {
      const r = [0.0165, 0.0122, 0.0112][s]!;
      d = smin(d, rod(x, y, z, ...thumb[s]!, r, ...thumb[s + 1]!, [0.0122, 0.0112, 0.0094][s]!), s ? 0.005 : 0.02);
    }
    // The leather bunches at the joints and at the wrist.
    const crease = Math.min(Math.abs(x - 0.079), Math.abs(x - 0.044), Math.abs(x - 0.093));
    return d - 0.0021 + 0.0012 * step(0.005, 0, crease) + 0.0011 * noise(x * 90, y * 90, z * 90) + 0.0012 * Math.sin((x - y) * 260) * step(0.118, 0.15, x);
  };
  made.add(mesh(sculpt(f, [0, -0.1, -0.05], [0.21, 0.06, 0.1], 0.0027, (x, y, z) => {
    const worn = step(0.1, 0.6, noise(x * 34, y * 34, z * 34 + 4));
    const c = blend([0.26, 0.125, 0.062], [0.14, 0.068, 0.038], 0.5 + 0.5 * noise(x * 60, y * 60, z * 60));
    return blend(c, [0.4, 0.22, 0.12], worn * 0.6);
  }, 0.012), leather));
  made.add(mesh(sculpt((x, y, z) => {
    const u = Math.max(0, (x - 0.165) / 0.2);
    const d = rod(x, y, z, 0.172, -0.062, 0.06, 0.04, 0.36, -0.33, 0.28, 0.07);
    const fold = 0.0035 * Math.sin(u * 60 + 4 * noise(x * 20, y * 20, z * 20)) + 0.006 * noise(x * 30, y * 30, z * 30);
    const open = rod(x, y, z, 0.14, -0.022, 0.022, 0.029, 0.195, -0.094, 0.087, 0.022);
    return smax(d + fold, -open, 0.006);
  }, [0.11, -0.36, 0], [0.42, 0, 0.32], 0.0056, () => [0.13, 0.1, 0.08], 0.02), wool));
  return made;
});

/** One of the cattle: a head and neck, over the rail of its stall. The face looks along +z. */
export const cow = (horned: boolean): { root: THREE.Group; eyes: THREE.MeshStandardMaterial; lids: Lid[] } => named(horned ? 'ox' : 'cow', () => {
  const root = new THREE.Group();
  const horns: Rgb[][] = [-1, 1].map((s) => [[s * 0.075, 0.1, -0.03], [s * 0.15, 0.125, -0.025], [s * 0.2, 0.175, 0.01], [s * 0.205, 0.245, 0.045]] as Rgb[]);
  const hornAt: Sdf = (x, y, z) => horned
    ? Math.min(...horns.map((h) => smin(smin(rod(x, y, z, ...h[0]!, 0.026, ...h[1]!, 0.021), rod(x, y, z, ...h[1]!, 0.021, ...h[2]!, 0.014), 0.015), rod(x, y, z, ...h[2]!, 0.014, ...h[3]!, 0.004), 0.012)))
    : 1;
  const muzzle = (x: number, y: number, z: number): number => egg(x, y, z, 0, -0.262, 0.262, 0.082, 0.056, 0.058);
  const flesh: Sdf = (x, y, z) => {
    const a = Math.abs(x);
    let d = egg(x, y, z, 0, 0.02, 0, 0.112, 0.112, 0.125);
    d = smin(d, rod(x, y, z, 0, 0, 0.05, 0.098, 0, -0.215, 0.225, 0.063), 0.06);
    d = smin(d, muzzle(x, y, z), 0.03);
    d = smin(d, rod(x, y, z, 0, -0.12, 0.0, 0.072, 0, -0.29, 0.2, 0.04), 0.04);
    d = smin(d, rod(a, y, z, 0.07, 0.045, 0.1, 0.02, 0.112, 0.02, 0.05, 0.022), 0.03);
    d = smin(d, rod(a, y, z, 0.082, -0.06, 0.1, 0.014, 0.05, -0.17, 0.2, 0.01), 0.03);
    d = smax(d, -egg(a, y, z, 0.106, -0.008, 0.088, 0.024, 0.019, 0.026), 0.008);
    d = smin(d, Math.max(egg(a, y, z, 0.1, -0.006, 0.086, 0.032, 0.027, 0.032), -egg(a, y, z, 0.12, -0.009, 0.1, 0.024, 0.0165, 0.026)), 0.012);
    d = smax(d, -egg(a, y, z, 0.043, -0.246, 0.314, 0.013, 0.01, 0.018), 0.008);
    d = smax(d, -egg(x, y - 0.2 * x * x, z, 0, -0.292, 0.27, 0.085, 0.0035, 0.06), 0.004);
    // Ears.
    const ex = a - 0.115, ey = y - 0.045 + ex * 0.25, ez = z + 0.045;
    d = smin(d, smax(egg(ex, ey, ez, 0.075, 0, 0, 0.09, 0.042, 0.018), -egg(ex, ey, ez, 0.085, 0, 0.018, 0.07, 0.028, 0.014), 0.006), 0.02);
    d = smin(d, rod(x, y, z, 0, 0.0, -0.08, 0.115, 0, -0.18, -0.62, 0.23), 0.09);
    d = smin(d, rod(x, y, z, 0, -0.22, -0.12, 0.03, 0, -0.55, -0.5, 0.05), 0.1);
    const back = step(-0.02, -0.2, z);
    return d + 0.0018 * back * Math.sin(y * 45 + z * 60 + 3 * noise(x * 8, y * 8, z * 8)) + 0.003 * noise(x * 28, y * 28, z * 28);
  };
  const skinned = mesh(sculpt((x, y, z) => smin(flesh(x, y, z), hornAt(x, y, z), 0.012), [-0.32, -0.62, -0.72], [0.32, 0.29, 0.36], 0.0072, (x, y, z) => {
    if (hornAt(x, y, z) < flesh(x, y, z)) return blend([0.32, 0.26, 0.17], [0.05, 0.04, 0.035], step(0.17, 0.24, y));
    const wet = step(0.02, -0.004, muzzle(x, y, z) - 0.004 * noise(x * 60, y * 60, z * 60));
    const blaze = horned ? 0 : step(0.045, 0.025, Math.abs(x + 0.012 * noise(1, y * 12, z * 12))) * step(-0.05, 0.05, z) * step(0.12, 0.06, y);
    let c = blend([0.12, 0.062, 0.035], [0.055, 0.032, 0.022], step(-0.3, 0.6, noise(x * 9, y * 9, z * 9)));
    c = blend(c, [0.45, 0.4, 0.34], blaze);
    c = blend(c, [0.1, 0.06, 0.055], wet);
    return blend(c, [0.015, 0.011, 0.01], step(0.045, 0.032, Math.hypot(Math.abs(x) - 0.106, y + 0.008, z - 0.088)));
  }, 0.04), solid({ grain: [120, 60, 120], bump: 0.0012, roughness: 0.6, contrast: 0.35 }));
  root.add(skinned);
  const face = (x: number, y: number, z: number): boolean =>
    muzzle(x, y, z) > 0.012 && hornAt(x, y, z) > 0.008 && Math.hypot(Math.abs(x) - 0.106, y + 0.008, z - 0.088) > 0.04;
  root.add(furred(skinned.geometry, { count: 42000, length: 0.018, width: 0.0006, fall: 0.3, lie: 1.5, tuft: 0.6, colors: horned ? [[0.03, 0.02, 0.015], [0.11, 0.07, 0.045]] : [[0.09, 0.045, 0.025], [0.27, 0.15, 0.085]], keep: face }));
  root.add(furred(skinned.geometry, { count: 9000, length: 0.075, width: 0.0008, fall: 0.8, tuft: 0.9, colors: [[0.07, 0.04, 0.025], [0.24, 0.15, 0.09]], keep: (x, y, z) => Math.abs(x) < 0.07 && y > 0.075 && z > -0.1 && hornAt(x, y, z) > 0.01 }));
  const m = gaze('cow');
  const lids = eyesIn(root, m, [0.0965, -0.007, 0.0835], 0.0238, { skin: (x, y, z) => blend([0.07, 0.042, 0.03], [0.035, 0.022, 0.018], 0.5 + 0.5 * noise(x * 90, y * 200, z * 90)), upper: 0.5, lower: 0.48, turn: 0.62,
    lash: (g) => furred(g, { count: 5200, length: 0.46, width: 0.012, fall: 0.2, lie: -0.1, out: 1, tuft: 0, curl: 0.15, colors: [[0.03, 0.02, 0.015], [0.12, 0.085, 0.06]], keep: (x, y, z) => { const rim = 0.5 * (1 - 0.72 * x * x); return y * Math.cos(rim) - z * Math.sin(rim) < 0.03 && z > 0.45 && Math.hypot(x, y, z) > 1.1; } }) });
  return { root, eyes: m, lids };
});

/** The rest of the animal, from the shoulders (at the origin) back along +z. */
export const trunk = (): THREE.Group => named('trunk', () => {
  const g = new THREE.Group();
  const flesh: Sdf = (x, y, z) => {
    let d = egg(x, y, z, 0, -0.16, 0.48, 0.33, 0.4, 0.56);
    d = smin(d, egg(x, y, z, 0, -0.05, 0.06, 0.25, 0.3, 0.27), 0.14);
    d = smin(d, rod(x, y, z, 0, 0.13, 0.05, 0.09, 0, 0.13, 0.85, 0.09), 0.12);
    d = smin(d, egg(Math.abs(x), y, z, 0.17, 0.04, 0.84, 0.1, 0.1, 0.14), 0.1);
    d = smin(d, rod(Math.abs(x), y, z, 0.17, -0.4, 0.08, 0.1, 0.16, -1.15, 0.06, 0.055), 0.08);
    d = smin(d, rod(Math.abs(x), y, z, 0.18, -0.4, 0.88, 0.12, 0.17, -1.15, 0.92, 0.055), 0.08);
    return d + 0.006 * noise(x * 12, y * 12, z * 12);
  };
  const hide = mesh(sculpt(flesh, [-0.42, -1.22, -0.28], [0.42, 0.32, 1.12], 0.02, (x, y, z) =>
    blend([0.12, 0.062, 0.035], [0.055, 0.032, 0.022], step(-0.3, 0.6, noise(x * 5, y * 5, z * 5))), 0.08), solid({ grain: [120, 60, 120], bump: 0.0012, roughness: 0.65, contrast: 0.35 }));
  g.add(hide);
  g.add(furred(hide.geometry, { count: 24000, length: 0.034, width: 0.0011, fall: 0.5, lie: 1.3, colors: [[0.045, 0.031, 0.022], [0.16, 0.108, 0.07]], keep: (_x, y) => y > -0.6 }));
  return g;
});
