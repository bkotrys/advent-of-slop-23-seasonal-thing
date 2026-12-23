import * as THREE from 'three';
import { ball, egg, named, noise, rod, sculpt, shade, smax, smin, solid, tape } from './sdf';
import type { Paint, Sdf } from './sdf';
import { gaze } from './eyes';
import { Body } from './body';
import { strands } from './hair';
import type { Coat } from './hair';

// The carolers: kolędnicy, who go from house to house in masks. The goat, the straw bear, Death, and two in sacks.

export type Who = 'goat' | 'bear' | 'death' | 'sack' | 'child';
export type Figure = { who: Who; root: THREE.Group; head: THREE.Group; jaw: THREE.Object3D | null; eyes: THREE.MeshStandardMaterial; balls: THREE.Object3D[]; height: number;
  /** Inside the head and the body, for the small movements that go on under what the story asks for. */
  skull: THREE.Group; body: Body; prop: THREE.Object3D | null };

type Rgb = [number, number, number];
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const blend = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const step = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const mesh = (g: THREE.BufferGeometry, m: THREE.Material): THREE.Mesh => {
  const made = new THREE.Mesh(g, m);
  made.castShadow = true;
  made.receiveShadow = true;
  return made;
};

const carved = solid({ grain: [95, 14, 60], bump: 0.004, roughness: 0.62, contrast: 0.75 });
const bone = solid({ grain: [130, 90, 130], bump: 0.0011, roughness: 0.56, contrast: 0.75, crack: 1 });
/** Bare skin on a muzzle: pores, creases, and wet. */
const snout = solid({ grain: [330, 300, 330], bump: 0.0011, roughness: 0.46, contrast: 0.7, crack: 0.6 });
const skin = (body: Body, i: number): THREE.Material => solid({ grain: [90, 60, 90], bump: 0.0016, roughness: 0.55, contrast: 0.35, fingers: body.fingers[i]! });
const woven = { grain: [70, 26, 70] as Rgb, bump: 0.0006, roughness: 0.95, contrast: 0.45, double: true, scan: { name: 'linen', size: 0.3, deep: 0.9 } };
const cloth = solid({ ...woven, loose: 0.012 });
const burlap = solid({ grain: [60, 60, 60], bump: 0.0008, roughness: 1, contrast: 0.5, double: true, scan: { name: 'linen', size: 0.62, deep: 1.5 } });
/** An old glove: greased, cracked where it bends. */
const leather = solid({ grain: [260, 210, 260], bump: 0.0008, roughness: 0.86, contrast: 0.6, crack: 0.9 });
const wool = solid({ grain: [420, 420, 420], bump: 0.0011, roughness: 1, contrast: 0.7, double: true, scan: { name: 'linen', size: 0.24, deep: 1.1 } });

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

/** A long hand, a little clawed. It hangs from the wrist along -y, its palm towards +z. */
let handShape: THREE.BufferGeometry | null = null;
const hand = (left: boolean, m: THREE.Material): THREE.Mesh => {
  handShape ??= named('hand', () => {
    const fingers: Rgb[][] = [
      [[0.036, -0.075, 0], [0.043, -0.125, 0.012], [0.041, -0.162, 0.034], [0.036, -0.186, 0.058]],
      [[0.013, -0.083, 0], [0.015, -0.142, 0.01], [0.014, -0.185, 0.034], [0.011, -0.212, 0.063]],
      [[-0.01, -0.081, 0], [-0.013, -0.135, 0.012], [-0.013, -0.175, 0.036], [-0.011, -0.2, 0.062]],
      [[-0.031, -0.073, 0], [-0.039, -0.113, 0.012], [-0.041, -0.143, 0.032], [-0.038, -0.162, 0.052]],
      [[0.034, -0.02, 0.01], [0.062, -0.052, 0.028], [0.069, -0.088, 0.046], [0.065, -0.113, 0.062]],
    ];
    const f: Sdf = (x, y, z) => {
      let d = egg(x, y, z, 0.002, -0.045, 0, 0.043, 0.052, 0.017);
      d = smin(d, rod(x, y, z, 0, 0.05, -0.004, 0.026, 0, -0.01, 0, 0.024), 0.03);
      for (const j of fingers)
        for (let s = 0; s < 3; s++) {
          const a = j[s]!, b = j[s + 1]!;
          const r = 0.0095 - s * 0.0014;
          d = smin(d, rod(x, y, z, ...a, r, ...b, s === 2 ? 0.0042 : r - 0.0012), 0.007);
          d = smin(d, ball(x, y, z, ...b, s === 2 ? 0.004 : r + 0.0006), 0.004);
        }
      // Tendons on the back.
      return d - 0.0018 * Math.max(0, Math.sin(x * 270)) * step(0, -0.05, y) * (z < 0 ? 1 : 0);
    };
    const tip = (x: number, y: number, z: number): number =>
      Math.min(...fingers.map((j) => Math.hypot(x - j[3]![0], y - j[3]![1], z - j[3]![2])));
    return sculpt(f, [-0.06, -0.23, -0.04], [0.09, 0.06, 0.085], 0.0036, (x, y, z) =>
      blend([0.09, 0.07, 0.06], blend([0.44, 0.39, 0.33], [0.3, 0.27, 0.26], 0.5 + 0.5 * noise(x * 60, y * 60, z * 60)), step(0.006, 0.04, tip(x, y, z))), 0.012);
  });
  const made = mesh(handShape, m);
  if (left) made.scale.x = -1;
  return made;
};

const eyes = (head: THREE.Group, m: THREE.Material, x: number, y: number, z: number, r: number): void => {
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 24), m);
    e.name = 'eye';
    e.castShadow = false;
    e.position.set(x * s, y, z);
    head.add(e);
  }
};

const teeth = (
  row: number, along: (t: number) => Rgb, size: number, down: boolean,
): THREE.Mesh => {
  const f: Sdf = (x, y, z) => {
    let d = 1;
    for (let i = 0; i < row; i++) {
      const c = along(row === 1 ? 0.5 : i / (row - 1));
      const wob = noise(i * 5.3, row, 2.2);
      d = Math.min(d, egg(x, y, z, c[0], c[1] + (down ? -1 : 1) * size * 0.45, c[2], size * (0.46 + wob * 0.1), size * (0.85 + wob * 0.55), size * 0.36));
    }
    return d;
  };
  const box = new THREE.Box3();
  for (let i = 0; i < row; i++) box.expandByPoint(new THREE.Vector3(...along(row === 1 ? 0.5 : i / (row - 1))));
  box.expandByScalar(size * 2);
  return mesh(sculpt(f, box.min.toArray(), box.max.toArray(), size * 0.17, (_x, y) => {
    const k = step(-size, size, (down ? -1 : 1) * (y - (box.min.y + box.max.y) / 2));
    return blend([0.09, 0.05, 0.02], [0.34, 0.26, 0.13], k);
  }, size * 0.5), bone);
};

const goatHead = (m: THREE.Material): { head: THREE.Group; jaw: THREE.Object3D } => {
  const head = new THREE.Group();
  const horn = (s: number): Rgb[] => Array.from({ length: 9 }, (_, i) => {
    const u = i / 8;
    return [s * (0.045 + 0.05 * u + 0.14 * u * u), 0.13 + 0.3 * u - 0.03 * u * u, -0.01 - 0.2 * u * u + 0.03 * Math.sin(u * 6)] as Rgb;
  });
  const horns = [horn(-1), horn(1)];
  const hornAt: Sdf = (x, y, z) => {
    let d = 1;
    for (const h of horns)
      for (let i = 0; i < 8; i++) {
        const r = 0.031 * (1 - i / 8.6), r2 = 0.031 * (1 - (i + 1) / 8.6);
        d = smin(d, rod(x, y, z, ...h[i]!, r, ...h[i + 1]!, r2), 0.012);
      }
    return d - 0.0028 * Math.sin(y * 260 + z * 120);
  };
  const skull: Sdf = (x, y, z) => {
    const a = Math.abs(x);
    let d = egg(x, y, z, 0, 0.06, 0, 0.088, 0.105, 0.115);
    d = smin(d, rod(x, y, z, 0, 0.03, 0.06, 0.076, 0, -0.105, 0.225, 0.047), 0.05);
    d = smin(d, egg(x, y, z, 0, -0.118, 0.245, 0.046, 0.034, 0.036), 0.03);
    d = smin(d, rod(a, y, z, 0.018, 0.115, 0.1, 0.018, 0.092, 0.095, 0.05, 0.02), 0.018);
    d = smin(d, rod(a, y, z, 0.066, 0.02, 0.08, 0.018, 0.04, -0.06, 0.17, 0.014), 0.025);
    d = smax(d, -egg(a, y, z, 0.07, 0.062, 0.092, 0.029, 0.024, 0.034), 0.012);
    d = smax(d, -rod(a, y, z, 0.021, -0.112, 0.282, 0.0085, 0.03, -0.1, 0.262, 0.007), 0.008);
    d = smax(d, -egg(x, y, z, 0, -0.145, 0.12, 0.045, 0.032, 0.12), 0.01);
    // Ears, drooping.
    d = smin(d, egg(a, y + (a - 0.1) * 0.55, z, 0.155, 0.075, -0.02, 0.085, 0.022, 0.012 + 0.012 * step(0.24, 0.12, a)), 0.02);
    // The knife's facets.
    return d + 0.0022 * noise(x * 55, y * 38, z * 55) + 0.0015 * noise(x * 120, y * 60, z * 120);
  };
  const face: Sdf = (x, y, z) => smin(skull(x, y, z), hornAt(x, y, z), 0.012);
  head.add(mesh(sculpt(face, [-0.27, -0.2, -0.28], [0.27, 0.45, 0.32], 0.0056, (x, y, z) => {
    if (hornAt(x, y, z) < skull(x, y, z)) return blend([0.2, 0.15, 0.1], [0.05, 0.04, 0.035], step(0.15, 0.4, y));
    const worn = step(-0.1, 0.5, noise(x * 26, y * 26, z * 26));
    const black: Rgb = [0.045, 0.034, 0.028], wood: Rgb = [0.23, 0.13, 0.07];
    const c = blend(blend(black, wood, worn * 0.4), [0.034, 0.025, 0.023], step(0.215, 0.255, z) * 0.85);
    return blend(c, [0.05, 0.006, 0.005], step(-0.105, -0.13, y) * step(0.12, 0.2, z) * 0.6);
  }, 0.03), snout));
  const hide = (head.children[0] as THREE.Mesh).geometry;
  const lids = (x: number, y: number, z: number): number => Math.hypot(Math.abs(x) - 0.07, y - 0.062, z - 0.092);
  head.add(furred(hide, { count: 62000, length: 0.017, width: 0.00042, fall: 0.35, lie: 1.5, tuft: 0.5, colors: [[0.03, 0.021, 0.016], [0.2, 0.135, 0.085]],
    keep: (x, y, z) => hornAt(x, y, z) > 0.006 && lids(x, y, z) > 0.031 && !(z > 0.235 && y < -0.08) && !(y < -0.125 && z > 0.05) }));
  head.add(furred(hide, { count: 9000, length: 0.12, width: 0.0006, fall: 0.8, tuft: 0.9, colors: [[0.03, 0.02, 0.016], [0.24, 0.18, 0.13]], cast: true,
    keep: (x, y, z) => hornAt(x, y, z) > 0.008 && ((Math.abs(x) < 0.05 && y > 0.12 && z < 0.09) || (y < -0.07 && z < 0.1 && z > -0.02)) }));
  eyes(head, m, 0.066, 0.062, 0.078, 0.0205);
  head.add(teeth(7, (t) => {
    const a = (t - 0.5) * 2.3;
    return [Math.sin(a) * 0.03, -0.142 + 0.012 * Math.cos(a * 1.2), 0.222 + Math.cos(a) * 0.03];
  }, 0.016, true));

  const jaw = new THREE.Group();
  jaw.position.set(0, -0.045, 0.03);
  jaw.add(mesh(sculpt((x, y, z) => {
    let d = rod(x, y, z, 0, -0.05, 0.01, 0.055, 0, -0.112, 0.17, 0.036);
    d = smax(d, -egg(x, y, z, 0, -0.045, 0.12, 0.034, 0.045, 0.1), 0.01);
    return d + 0.002 * noise(x * 55, y * 40, z * 55);
  }, [-0.08, -0.17, -0.06], [0.08, 0.03, 0.22], 0.0058, (x, y, z) => {
    const c = blend([0.05, 0.037, 0.03], [0.2, 0.115, 0.06], step(-0.1, 0.5, noise(x * 26, y * 26, z * 26)));
    return blend(c, [0.045, 0.004, 0.004], step(0.045, 0.02, Math.abs(x)) * step(-0.1, -0.06, y));
  }, 0.03), snout));
  jaw.add(furred((jaw.children[0] as THREE.Mesh).geometry, { count: 9000, length: 0.014, width: 0.00042, fall: 0.4, lie: 1.2, colors: [[0.03, 0.021, 0.016], [0.16, 0.11, 0.07]], keep: (x, y, z) => y < -0.075 || Math.abs(x) > 0.036 || z < 0 }));
  jaw.add(furred((jaw.children[0] as THREE.Mesh).geometry, { count: 5000, length: 0.13, width: 0.0006, fall: 0.75, tuft: 1, curl: 0.8, colors: [[0.05, 0.036, 0.028], [0.3, 0.23, 0.17]], cast: true, keep: (_x, y, z) => y < -0.118 && z > 0.07 }));
  jaw.add(teeth(7, (t) => {
    const a = (t - 0.5) * 2.3;
    return [Math.sin(a) * 0.027, -0.083, 0.158 + Math.cos(a) * 0.027];
  }, 0.015, false));
  head.add(jaw);
  return { head, jaw };
};

const bearHead = (m: THREE.Material): { head: THREE.Group; jaw: THREE.Object3D } => {
  const head = new THREE.Group();
  head.add(mesh(sculpt((x, y, z) => {
    const a = Math.abs(x);
    let d = egg(x, y, z, 0, 0.06, 0, 0.145, 0.14, 0.135);
    d = smin(d, rod(x, y, z, 0, 0.02, 0.09, 0.075, 0, -0.005, 0.18, 0.056), 0.04);
    d = smin(d, egg(x, y, z, 0, 0.026, 0.222, 0.03, 0.02, 0.018), 0.01);
    d = smin(d, egg(a, y, z, 0.115, 0.178, -0.01, 0.042, 0.045, 0.022), 0.02);
    d = smax(d, -egg(a, y, z, 0.115, 0.182, 0.018, 0.022, 0.025, 0.014), 0.008);
    d = smin(d, rod(a, y, z, 0.02, 0.112, 0.118, 0.018, 0.09, 0.128, 0.085, 0.016), 0.02);
    d = smax(d, -egg(a, y, z, 0.057, 0.082, 0.125, 0.023, 0.02, 0.028), 0.01);
    d = smax(d, -egg(x, y, z, 0, -0.052, 0.17, 0.05, 0.034, 0.09), 0.012);
    return d + 0.0035 * noise(x * 34, y * 26, z * 34) + 0.0015 * noise(x * 90, y * 60, z * 90);
  }, [-0.2, -0.12, -0.16], [0.2, 0.25, 0.26], 0.0058, (x, y, z) => {
    if (egg(x, y, z, 0, 0.026, 0.222, 0.03, 0.02, 0.018) < 0.006) return [0.02, 0.017, 0.015];
    const mouth = step(-0.02, -0.045, y) * step(0.09, 0.14, z) * step(0.075, 0.04, Math.abs(x));
    return blend(blend([0.035, 0.022, 0.015], [0.14, 0.078, 0.042], step(-0.3, 0.6, noise(x * 24, y * 24, z * 24))), [0.05, 0.004, 0.004], mouth);
  }, 0.03), snout));
  eyes(head, m, 0.056, 0.079, 0.0995, 0.0155);
  const pelt = head.children[0] as THREE.Mesh;
  head.add(furred(pelt.geometry, { count: 60000, length: 0.034, width: 0.0006, fall: 0.35, lie: 0.9, tuft: 0.8, colors: [[0.02, 0.013, 0.009], [0.15, 0.085, 0.045]],
    keep: (x, y, z) => z < 0.185 && Math.hypot(Math.abs(x) - 0.057, y - 0.082, z - 0.125) > 0.034 && !(y < -0.015 && z > 0.1) && noise(x * 13, y * 13, z * 13) < 0.5 }));
  head.add(furred(pelt.geometry, { count: 16000, length: 0.008, width: 0.0004, fall: 0.3, lie: 1.6, colors: [[0.03, 0.02, 0.014], [0.13, 0.08, 0.05]],
    keep: (x, y, z) => z >= 0.1 && y > -0.03 && egg(x, y, z, 0, 0.026, 0.222, 0.03, 0.02, 0.018) > 0.006 && Math.hypot(Math.abs(x) - 0.057, y - 0.082, z - 0.125) > 0.028 }));
  const arc = (y: number): ((t: number) => Rgb) => (t) => {
    const a = (t - 0.5) * 2.4;
    return [Math.sin(a) * 0.042, y, 0.165 + Math.cos(a) * 0.042];
  };
  head.add(teeth(8, arc(-0.02), 0.021, true));
  const jaw = new THREE.Group();
  jaw.add(mesh(sculpt((x, y, z) => {
    let d = rod(x, y, z, 0, -0.075, 0.03, 0.07, 0, -0.1, 0.165, 0.049);
    d = smax(d, y + 0.083, 0.012);
    d = smin(d, rod(Math.abs(x), y, z, 0.088, 0.0, 0.03, 0.02, 0.05, -0.088, 0.08, 0.026), 0.025);
    return d + 0.003 * noise(x * 34, y * 26, z * 34) + 0.0014 * noise(x * 90, y * 60, z * 90);
  }, [-0.13, -0.17, -0.06], [0.13, 0.04, 0.24], 0.0062, (x, y, z) =>
    blend(blend([0.045, 0.027, 0.017], [0.15, 0.085, 0.045], step(-0.3, 0.6, noise(x * 24, y * 24, z * 24))), [0.04, 0.004, 0.003], step(-0.092, -0.082, y) * step(0.06, 0.03, Math.abs(x)))
  , 0.03), snout));
  jaw.add(furred((jaw.children[0] as THREE.Mesh).geometry, { count: 12000, length: 0.022, width: 0.0005, fall: 0.4, colors: [[0.02, 0.013, 0.009], [0.14, 0.08, 0.045]], keep: (x, y, z) => y < -0.095 || z < 0.06 || Math.abs(x) > 0.055 }));
  jaw.add(teeth(8, arc(-0.09), 0.019, false));
  head.add(jaw);
  return { head, jaw };
};

const deathHead = (m: THREE.Material): THREE.Group => {
  const head = new THREE.Group();
  const f: Sdf = (x, y, z) => {
    const a = Math.abs(x);
    let d = egg(x, y, z, 0, 0.07, 0, 0.088, 0.12, 0.1);
    d = smin(d, egg(x, y, z, 0, -0.045, 0.035, 0.052, 0.105, 0.058), 0.05);
    d = smin(d, egg(a, y, z, 0.056, 0.012, 0.062, 0.022, 0.02, 0.022), 0.03);
    d = smin(d, rod(a, y, z, 0.01, 0.071, 0.104, 0.0125, 0.07, 0.079, 0.074, 0.013), 0.018);
    d = smin(d, rod(x, y, z, 0, 0.066, 0.094, 0.009, 0, 0.03, 0.11, 0.008), 0.016);
    d = smax(d, -egg(a, y + 0.2 * a, z, 0.0085, -0.002, 0.105, 0.0098, 0.021, 0.04), 0.006);
    d = smax(d, -egg(a, y, z, 0.035, 0.036, 0.098, 0.0245, 0.0285, 0.05), 0.012);
    // A long, thin smile that goes too far up.
    const my = -0.062 + 7.2 * x * x;
    d = smax(d, -egg(x, y - my, z, 0, 0, 0.09, 0.062, 0.0105, 0.04), 0.006);
    d = smin(d, egg(x, y, z, 0, -0.142, 0.06, 0.021, 0.017, 0.02), 0.02);
    return d + 0.0013 * noise(x * 60, y * 50, z * 60);
  };
  head.add(mesh(sculpt(f, [-0.12, -0.19, -0.12], [0.12, 0.21, 0.16], 0.0043, (x, y, z) => {
    const crack = Math.abs(noise(x * 19 + 3, y * 13, z * 19) + 0.35 * noise(x * 55, y * 47, z * 55));
    const line = step(0.05, 0.012, crack);
    const stain = step(0.1, 0.7, noise(x * 11, y * 5 + 4, z * 11));
    const tears = step(0.011, 0.004, Math.abs(Math.abs(x) - 0.036 - 0.004 * Math.sin(y * 90))) * step(0.03, 0.0, y) * step(-0.13, -0.02, y);
    let c = blend([0.47, 0.41, 0.31], [0.2, 0.145, 0.09], stain * 0.9);
    c = blend(c, [0.06, 0.045, 0.035], line * 0.85);
    return blend(c, [0.03, 0.02, 0.02], tears * 0.8);
  }, 0.026), bone));
  eyes(head, m, 0.0345, 0.033, 0.059, 0.0155);
  head.add(teeth(11, (t) => {
    const x = (t - 0.5) * 0.078;
    return [x, -0.055 + 7.2 * x * x, 0.083 - 3.4 * x * x];
  }, 0.0098, true));
  return head;
};

const sackHead = (m: THREE.Material, seed: number): THREE.Group => {
  const head = new THREE.Group();
  const f: Sdf = (x, y, z) => {
    let d = egg(x, y, z, 0.004, 0.055, 0, 0.108, 0.15, 0.12);
    d = smin(d, rod(x, y, z, 0, -0.06, 0, 0.07, 0, -0.105, 0, 0.058), 0.05);
    d = smin(d, egg(x, y, z, 0, -0.17, 0.005, 0.12, 0.05, 0.115), 0.03);
    d = smin(d, rod(x, y, z, -0.055, 0.19, -0.02, 0.028, -0.115, 0.215, -0.03, 0.012), 0.05);
    d = smin(d, rod(x, y, z, 0.055, 0.19, -0.02, 0.028, 0.105, 0.23, -0.03, 0.012), 0.05);
    const pull = step(0.06, -0.09, y);
    d += 0.007 * pull * Math.sin(Math.atan2(x, z) * 15 + noise(x * 9, y * 9, z * 9) * 3);
    d += 0.007 * noise(x * 16 + seed, y * 12, z * 16) + 0.003 * noise(x * 45, y * 45, z * 45);
    d = smax(d, -egg(x, y, z, -0.041, 0.064 + 0.25 * (x + 0.041), 0.12, 0.021, 0.0145, 0.05), 0.007);
    d = smax(d, -egg(x, y, z, 0.044, 0.06 - 0.3 * (x - 0.044), 0.12, 0.018, 0.0125, 0.05), 0.007);
    return d;
  };
  const stitch = (x: number, y: number): number => {
    const my = -0.028 + 0.012 * Math.sin(x * 40 + seed);
    const line = Math.abs(y - my) < 0.0035 ? 1 : 0;
    const cross = Math.abs(((x * 85) % 1 + 1) % 1 - 0.5) < 0.14 && Math.abs(y - my) < 0.013 ? 1 : 0;
    return Math.abs(x) < 0.056 ? Math.max(line, cross) : 0;
  };
  head.add(mesh(sculpt(f, [-0.16, -0.24, -0.16], [0.16, 0.27, 0.17], 0.0052, (x, y, z) => {
    const holes = Math.min(Math.hypot((x + 0.041) / 0.021, (y - 0.064) / 0.016), Math.hypot((x - 0.044) / 0.018, (y - 0.06) / 0.014));
    const damp = step(0.1, 0.8, noise(x * 8 + seed, y * 6, z * 8));
    let c = blend([0.27, 0.2, 0.12], [0.11, 0.08, 0.05], damp);
    if (z > 0) {
      c = blend(c, [0.012, 0.01, 0.009], step(1.7, 1.05, holes));
      c = blend(c, [0.025, 0.018, 0.014], stitch(x, y));
      c = blend(c, [0.1, 0.02, 0.014], step(0.012, 0.0, Math.abs(x - 0.02)) * step(-0.02, -0.035, y) * 0.8);
    }
    return c;
  }, 0.026), burlap));
  head.add(furred((head.children[0] as THREE.Mesh).geometry, { count: 1300, length: 0.009, width: 0.0001, fall: 0.2, lie: 0.5, tuft: 0, curl: 1, rough: 0.9, colors: [[0.14, 0.1, 0.06], [0.4, 0.31, 0.2]] }));
  const rope = mesh(new THREE.TorusGeometry(0.073, 0.0085, 8, 30), new THREE.MeshStandardMaterial({ color: 0x3a2b18, roughness: 1 }));
  rope.rotation.x = Math.PI / 2 + 0.06;
  rope.position.y = -0.098;
  head.add(rope);
  eyes(head, m, 0.0425, 0.0615, 0.0725, 0.016);
  return head;
};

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
  const m = gaze(who === 'goat' ? 'goat' : 'human');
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
  const body = robe(o, (x, y, z) => {
    const c = blend(tint[who][0], tint[who][1], step(-0.2, 0.6, noise(x * 5, y * 4, z * 5)));
    // Wet and dirty at the hem.
    return blend([0.04, 0.032, 0.026], c, step(0.02, 0.4 + 0.1 * noise(x * 8, 1, z * 8), y));
  });
  const under = new Body(o.shoulder, o.wide, o.stoop, o.bend, o.hands);
  const dressed = mesh(body, solid({ ...woven, loose: 0.012, body: under }));
  dressed.customDepthMaterial = dressed.customDistanceMaterial = shade(0.012, under);
  dressed.frustumCulled = false;
  root.add(dressed);
  if (who === 'goat') root.add(furred(body, { count: 90000, length: 0.1, width: 0.0008, fall: 0.75, lie: 0.6, tuft: 1, curl: 1, rough: 0.7, colors: fleece, loose: 0.012, body: under, cast: true, keep: (_x, y) => y > 0.04 }));
  if (who === 'bear') {
    const straw: [Rgb, Rgb] = [[0.5, 0.35, 0.14], [0.24, 0.15, 0.06]];
    root.add(furred(body, { count: 42000, length: 0.24, width: 0.0017, fall: 0.8, lie: 0.9, tuft: 0.7, curl: 0.12, colors: straw, loose: 0.012, body: under, cast: true, keep: (_x, y) => y > 0.1 }));
    for (const y of [0.5, 0.95, 1.3]) {
      const tie = mesh(new THREE.TorusGeometry(0.36 - y * 0.04, 0.016, 8, 40), new THREE.MeshStandardMaterial({ color: 0x4a3216, roughness: 1 }));
      tie.scale.y = 0.8;
      tie.rotation.x = Math.PI / 2;
      tie.position.set(0, y, 0.09 * (y / 1.6) ** 2);
      root.add(tie);
      under.pin(tie);
    }
  }
  for (const s of [0, 1] as const) {
    const h = hand(s === 0, skin(under, s));
    h.position.set(o.hands[s][0], o.hands[s][1] - 0.075, o.hands[s][2] + 0.005);
    h.scale.multiplyScalar(who === 'child' ? 0.8 : 1.18);
    h.rotation.set(s === 1 && (who === 'death' || who === 'sack') ? -1.2 : -0.12, 0, (s ? 1 : -1) * 0.1);
    root.add(h);
    under.pin(h, s ? 1 : -1);
  }

  let head: THREE.Group, jaw: THREE.Object3D | null = null;
  if (who === 'goat') ({ head, jaw } = goatHead(m));
  else if (who === 'bear') ({ head, jaw } = bearHead(m));
  else if (who === 'death') head = deathHead(m);
  else head = sackHead(m, who === 'child' ? 9 : 2);
  const hold = new THREE.Group();
  hold.position.set(...o.neck);
  hold.rotation.x = o.tilt;
  hold.scale.setScalar(who === 'goat' ? 1.18 : who === 'bear' ? 1.12 : who === 'child' ? 0.92 : 1.06);
  hold.add(head);
  root.add(hold);
  under.pin(hold);

  if (who === 'goat') head.add(furred(head.children[0] instanceof THREE.Mesh ? head.children[0].geometry : body, {
    count: 12000, length: 0.085, width: 0.0007, fall: 0.8, tuft: 1, curl: 1, rough: 0.7, colors: fleece, cast: true, keep: (_x, y, z) => z < 0.02 && y < 0.14 && y > -0.2,
  }));
  if (who === 'death') {
    // The hood is one more fold of the shroud, open at the front.
    const hood = mesh(sculpt((x, y, z) => {
      const w = 0.01 * noise(x * 12, y * 8, z * 12) + 0.006 * Math.sin(Math.atan2(x, z) * 13 + y * 9);
      let d = egg(x, y, z, 0, 0.05, -0.02, 0.145, 0.205, 0.155) + w;
      d = smin(d, rod(x, y, z, 0, -0.12, -0.03, 0.13, 0, -0.27, -0.02, 0.2) + w, 0.08);
      d = Math.max(d, -(d + 0.021));
      return smax(d, -egg(x, y, z, 0, -0.01, 0.17, 0.092, 0.19, 0.15), 0.014);
    }, [-0.24, -0.34, -0.24], [0.24, 0.3, 0.22], 0.0085, (x, y, z) =>
      blend(tint.death[0], tint.death[1], step(-0.2, 0.6, noise(x * 7, y * 5, z * 7))), 0.05), cloth);
    hold.add(hood);
    const s = scythe();
    s.position.set(0.34, 0, 0.34);
    s.rotation.y = -0.25;
    s.name = 'prop';
    root.add(s);
    under.pin(s, 1);
  }
  if (who === 'sack') {
    const s = star();
    s.position.set(0.27, 0, 0.31);
    s.name = 'prop';
    root.add(s);
    under.pin(s, 1);
  }
  const balls: THREE.Object3D[] = [];
  head.traverse((e) => { if (e.name === 'eye') balls.push(e); });
  const skull = new THREE.Group();
  skull.add(...head.children);
  head.add(skull);
  return { who, root, head, jaw, eyes: m, balls, height: o.neck[1], skull, body: under, prop: root.getObjectByName('prop') ?? null };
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
export const cow = (horned: boolean): { root: THREE.Group; eyes: THREE.MeshStandardMaterial } => named(horned ? 'ox' : 'cow', () => {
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
  eyes(root, m, 0.099, -0.007, 0.087, 0.0235);
  return { root, eyes: m };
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
