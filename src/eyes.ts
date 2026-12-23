import * as THREE from 'three';
import { noise } from './sdf';

export type Gaze = 'human' | 'goat' | 'cow';

/** A living eye, painted on a ball whose front is +z. */
const paint = (kind: Gaze): { map: THREE.Texture; shine: THREE.Texture } => {
  const W = 1024, H = 512, cx = W / 4, cy = H / 2, unit = W / (Math.PI * 2);
  const c = document.createElement('canvas'), s = document.createElement('canvas');
  c.width = s.width = W;
  c.height = s.height = H;
  const g = c.getContext('2d')!, e = s.getContext('2d')!;
  const im = g.createImageData(W, H);
  const iris = { human: 0.5, goat: 1.02, cow: 1.15 }[kind];
  const tones = {
    human: [[104, 112, 108], [52, 62, 66], [150, 122, 74]], goat: [[196, 138, 44], [92, 52, 14], [232, 186, 88]], cow: [[42, 22, 12], [18, 9, 6], [66, 36, 20]],
  }[kind] as [number[], number[], number[]];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const dx = (x - cx) / unit, dy = (y - cy) / unit, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
      let p: number[];
      if (r < iris) {
        const fibre = 0.5 + 0.5 * noise(a * 26, r * 5, 1) * 0.7 + 0.3 * noise(a * 60, r * 9, 4) * 0.5;
        const u = r / iris;
        p = tones[0].map((v, i) => (v * (1 - fibre) + tones[1][i]! * fibre) * (1 - 0.72 * Math.max(0, u - 0.75) * 4 * 0.9));
        const ring = Math.max(0, 1 - Math.abs(u - 0.45) * 6) * 0.5 * fibre;
        p = p.map((v, i) => v * (1 - ring) + tones[2][i]! * ring);
        const hole = kind === 'human' ? r / 0.2 : Math.hypot(dx / (kind === 'goat' ? 0.62 : 0.6), dy / (kind === 'goat' ? 0.2 : 0.34)) ** (kind === 'goat' ? 1.6 : 1);
        const open = Math.min(1, Math.max(0, (hole - 0.92) * 9));
        p = p.map((v) => v * open);
      } else {
        // The white: yellowed, and red with veins towards the corners.
        const far = Math.min(1, (r - iris) / 0.7);
        const vein = Math.max(0, 1 - Math.abs(noise(dx * 6 + noise(dx * 12, dy * 12, 7), dy * 9 + a, 3)) * 13) * (0.35 + 0.65 * far);
        const fine = Math.max(0, 1 - Math.abs(noise(dx * 15, dy * 19 + noise(dx * 20, dy * 20, 2) * 2, 8)) * 9) * 0.5 * far;
        const red = Math.min(1, vein + fine + far * 0.32);
        const edge = 0.35 + 0.65 * Math.min(1, (r - iris) / 0.07);
        p = [204 - 48 * red, 188 - 142 * red, 166 - 128 * red].map((v) => v * edge * (kind === 'human' ? 1 : 0.35));
      }
      im.data.set([...p, 255], (y * W + x) * 4);
    }
  g.putImageData(im, 0, 0);
  e.fillStyle = '#000';
  e.fillRect(0, 0, W, H);
  const glow = e.createRadialGradient(cx, cy, 2, cx, cy, unit * 0.5);
  glow.addColorStop(0, '#fff');
  glow.addColorStop(0.45, '#777');
  glow.addColorStop(1, '#000');
  e.fillStyle = glow;
  e.fillRect(0, 0, W, H);
  const map = new THREE.CanvasTexture(c), shine = new THREE.CanvasTexture(s);
  map.colorSpace = shine.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return { map, shine };
};

const made = new Map<Gaze, ReturnType<typeof paint>>();

/** Wet, and with a light at the back that shows only when asked for. */
export const gaze = (kind: Gaze): THREE.MeshPhysicalMaterial => {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xb09a8c, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.03, emissive: 0xc8ff90, emissiveIntensity: 0 });
  // There is no page when the shapes are baked.
  if (typeof document === 'undefined') return m;
  if (!made.has(kind)) made.set(kind, paint(kind));
  const { map, shine } = made.get(kind)!;
  m.map = map;
  m.emissiveMap = shine;
  return m;
};
