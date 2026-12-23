import * as THREE from 'three';
import { taped } from './sdf';
import type { Paint, Sdf } from './sdf';

// Cloth that has really hung: a mesh is dropped over a body, pulled by its weight, tied where it is tied,
// and left until it rests. This takes seconds, so `pnpm bake` does it and the page gets the folds.

type V3 = [number, number, number];
export type Sheet = { p: Float32Array; tri: number[]; /** Length of a thread between two points when nothing pulls it. */ rest?: (a: number, b: number) => number };

/** A sheet, or with `wrap` a tube, of nu by nv points. */
export const weave = (nu: number, nv: number, at: (u: number, v: number) => V3, size: [number, number], wrap = false): Sheet => {
  const p = new Float32Array(nu * nv * 3), tri: number[] = [], du = size[0] / (wrap ? nu : nu - 1), dv = size[1] / (nv - 1);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) p.set(at(i / (wrap ? nu : nu - 1), j / (nv - 1)), (j * nu + i) * 3);
  for (let j = 0; j < nv - 1; j++)
    for (let i = 0; i < (wrap ? nu : nu - 1); i++) {
      const a = j * nu + i, b = j * nu + ((i + 1) % nu), c = a + nu, d = b + nu;
      if ((i + j) % 2) tri.push(a, c, b, b, c, d);
      else tri.push(a, c, d, a, d, b);
    }
  return { p, tri, rest: (a, b) => {
    let x = Math.abs((a % nu) - (b % nu));
    if (wrap && x > nu / 2) x = nu - x;
    return Math.hypot(x * du, (Math.floor(a / nu) - Math.floor(b / nu)) * dv);
  } };
};

export type Hang = {
  /** What it lies on, looked up in a grid of this fineness. */
  body: Sdf; fine: number; thick?: number;
  seconds: number; rub?: number; stiff?: number; weight?: V3;
  /** 1 for points that something holds. */
  held?: (x: number, y: number, z: number, i: number) => boolean;
  /** Called at every step, with how far along it is, to tie or pull. */
  tie?: (p: Float32Array, u: number) => void;
};

/** The body on a grid: a lookup instead of a sum. */
const gridded = (f: Sdf, min: V3, max: V3, cell: number): ((x: number, y: number, z: number, out: Float64Array) => number) => {
  const n = [0, 1, 2].map((k) => Math.ceil((max[k]! - min[k]!) / cell) + 2) as V3, [nx, ny, nz] = n;
  const g = new Float32Array(nx * ny * nz);
  for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) g[q++] = f(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
  return (x, y, z, out) => {
    const fx = Math.min(nx - 1.001, Math.max(0, (x - min[0]) / cell)), fy = Math.min(ny - 1.001, Math.max(0, (y - min[1]) / cell)), fz = Math.min(nz - 1.001, Math.max(0, (z - min[2]) / cell));
    const i = fx | 0, j = fy | 0, k = fz | 0, u = fx - i, v = fy - j, w = fz - k, q = i + nx * (j + ny * k), Y = nx, Z = nx * ny;
    const a = g[q]!, b = g[q + 1]!, c = g[q + Y]!, d = g[q + Y + 1]!, e = g[q + Z]!, h = g[q + Z + 1]!, l = g[q + Z + Y]!, m = g[q + Z + Y + 1]!;
    const ab = a + (b - a) * u, cd = c + (d - c) * u, eh = e + (h - e) * u, lm = l + (m - l) * u;
    const lo = ab + (cd - ab) * v, hi = eh + (lm - eh) * v;
    out[0] = ((b - a) * (1 - v) + (d - c) * v) * (1 - w) + ((h - e) * (1 - v) + (m - l) * v) * w;
    out[1] = (cd - ab) * (1 - w) + (lm - eh) * w;
    out[2] = hi - lo;
    return lo + (hi - lo) * w;
  };
};

export const hang = (s: Sheet, o: Hang): void => {
  const { p, tri } = s, N = p.length / 3;
  // Every edge is a thread; across every edge the cloth resists being folded.
  const edge = new Map<number, number>(), A: number[] = [], B: number[] = [], L: number[] = [], K: number[] = [];
  const far = (a: number, b: number): number => Math.hypot(p[a * 3]! - p[b * 3]!, p[a * 3 + 1]! - p[b * 3 + 1]!, p[a * 3 + 2]! - p[b * 3 + 2]!);
  const rest = s.rest ?? far;
  const pairs: [number, number][] = [];
  for (let t = 0; t < tri.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = tri[t + e]!, b = tri[t + ((e + 1) % 3)]!, c = tri[t + ((e + 2) % 3)]!, key = Math.min(a, b) * N + Math.max(a, b);
      const other = edge.get(key);
      if (other === undefined) { edge.set(key, c); A.push(a); B.push(b); L.push(rest(a, b)); K.push(1); }
      else pairs.push([other, c]);
    }
  for (const [a, b] of pairs) { A.push(a); B.push(b); L.push(rest(a, b)); K.push(o.stiff ?? 0.02); }
  // In a mixed order, so that no direction is favoured.
  const order = Uint32Array.from(A.keys());
  let seed = 7;
  const random = (): number => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; }
  const ia = Uint32Array.from(order, (q) => A[q]! * 3), ib = Uint32Array.from(order, (q) => B[q]! * 3), il = Float32Array.from(order, (q) => L[q]!), ik = Float32Array.from(order, (q) => K[q]!);

  const w = new Float32Array(N).fill(1), v = new Float32Array(N * 3), was = new Float32Array(N * 3), to = new Float64Array(3), thick = o.thick ?? 0.003;
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < N * 3; i++) { min[i % 3] = Math.min(min[i % 3]!, p[i]!); max[i % 3] = Math.max(max[i % 3]!, p[i]!); }
  for (let i = 0; i < N; i++) if (o.held?.(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!, i)) w[i] = 0;
  const near = gridded(o.body, min.map((q) => q - 0.12) as V3, max.map((q) => q + 0.12) as V3, o.fine);
  const g = o.weight ?? [0, -9.8, 0], h = 1 / 720, steps = Math.round(o.seconds / h), rub = o.rub ?? 0.35;
  for (let i = 0; i < N * 3; i++) p[i]! += (random() - 0.5) * 0.0012 * w[Math.floor(i / 3)]!;
  for (let step = 0; step < steps; step++) {
    const u = step / steps, calm = u > 0.8 ? 0.985 : 0.9975;
    for (let i = 0; i < N * 3; i++) {
      was[i] = p[i]!;
      if (w[(i / 3) | 0]) { v[i] = (v[i]! + g[i % 3]! * h) * calm; p[i]! += v[i]! * h; }
    }
    for (let q = 0; q < ia.length; q++) {
      const a = ia[q]!, b = ib[q]!, wa = w[a / 3]!, wb = w[b / 3]!;
      if (wa + wb === 0) continue;
      const dx = p[a]! - p[b]!, dy = p[a + 1]! - p[b + 1]!, dz = p[a + 2]! - p[b + 2]!, l = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9;
      const k = ((l - il[q]!) / l / (wa + wb)) * ik[q]!;
      p[a]! -= dx * k * wa; p[a + 1]! -= dy * k * wa; p[a + 2]! -= dz * k * wa;
      p[b]! += dx * k * wb; p[b + 1]! += dy * k * wb; p[b + 2]! += dz * k * wb;
    }
    o.tie?.(p, u);
    for (let i = 0; i < N; i++) {
      if (!w[i]) continue;
      const q = i * 3, d = near(p[q]!, p[q + 1]!, p[q + 2]!, to) - thick;
      if (d >= 0) continue;
      const l = Math.hypot(to[0]!, to[1]!, to[2]!) + 1e-9, nx = to[0]! / l, ny = to[1]! / l, nz = to[2]! / l, push = Math.min(-d, 0.01);
      p[q]! += nx * push; p[q + 1]! += ny * push; p[q + 2]! += nz * push;
      const mx = p[q]! - was[q]!, my = p[q + 1]! - was[q + 1]!, mz = p[q + 2]! - was[q + 2]!, out = mx * nx + my * ny + mz * nz;
      p[q]! -= (mx - nx * out) * rub; p[q + 1]! -= (my - ny * out) * rub; p[q + 2]! -= (mz - nz * out) * rub;
    }
    for (let i = 0; i < N * 3; i++) v[i] = Math.max(-3, Math.min(3, (p[i]! - was[i]!) / h));
  }
};

/** A mesh from what has hung: smooth, dark in its folds, and coloured. It is cut where `cut` is above 0. */
export const finish = (s: Sheet, paint: Paint, o: { smooth?: number; depth?: number; cut?: Sdf; /** Where the points were before it hung, for `cut` to go by. */ flat?: Float32Array } = {}): THREE.BufferGeometry => {
  const N = s.p.length / 3, next: number[][] = Array.from({ length: N }, () => []);
  let p = s.p;
  const tri: number[] = [];
  for (let t = 0; t < s.tri.length; t += 3) {
    const f = [s.tri[t]!, s.tri[t + 1]!, s.tri[t + 2]!];
    f.forEach((a, e) => { const b = f[(e + 1) % 3]!; if (!next[a]!.includes(b)) next[a]!.push(b); if (!next[b]!.includes(a)) next[b]!.push(a); });
  }
  if (o.cut) {
    const was = o.flat ?? p;
    // The points just outside are drawn in to the line of the cut.
    const off = Float32Array.from({ length: N }, (_, i) => o.cut!(was[i * 3]!, was[i * 3 + 1]!, was[i * 3 + 2]!)), to = Float32Array.from(p);
    for (let i = 0; i < N; i++) {
      if (off[i]! <= 0) continue;
      const l = next[i]!.filter((j) => off[j]! <= 0);
      if (l.length) for (let c = 0; c < 3; c++) to[i * 3 + c] = l.reduce((sum, j) => { const t = off[i]! / (off[i]! - off[j]! + 1e-9); return sum + p[i * 3 + c]! + (p[j * 3 + c]! - p[i * 3 + c]!) * t; }, 0) / l.length;
    }
    p = to;
    for (let t = 0; t < s.tri.length; t += 3) { const f = [s.tri[t]!, s.tri[t + 1]!, s.tri[t + 2]!]; if (f.some((q) => off[q]! <= 0)) tri.push(...f); }
  } else tri.push(...s.tri);
  const soften = (from: Float32Array, k: number): Float32Array => {
    const to = new Float32Array(from.length);
    for (let i = 0; i < N; i++) {
      const l = next[i]!;
      for (let c = 0; c < 3; c++) { let sum = 0; for (const j of l) sum += from[j * 3 + c]!; to[i * 3 + c] = l.length ? from[i * 3 + c]! * (1 - k) + (sum / l.length) * k : from[i * 3 + c]!; }
    }
    return to;
  };
  for (let i = 0; i < (o.smooth ?? 2); i++) p = soften(p, 0.4);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setIndex(tri);
  g.computeVertexNormals();
  const n = g.getAttribute('normal').array, open = new Float32Array(N).fill(1), depth = o.depth ?? 1;
  // How deep a point lies below its surroundings, near and further round.
  let q = p, done = 0;
  for (const [turns, scale] of [[4, 160], [22, 62], [90, 30]] as const) {
    for (; done < turns; done++) q = soften(q, 0.8);
    for (let i = 0; i < N; i++) {
      const sunk = (q[i * 3]! - p[i * 3]!) * n[i * 3]! + (q[i * 3 + 1]! - p[i * 3 + 1]!) * n[i * 3 + 1]! + (q[i * 3 + 2]! - p[i * 3 + 2]!) * n[i * 3 + 2]!;
      open[i]! *= 1 / (1 + Math.max(0, sunk) * scale * depth);
    }
  }
  const color = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) color.set(paint(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!).map((c) => c * open[i]!), i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return g;
};

/** Made once and written down, like everything sculpted. */
export const drape = (make: () => THREE.BufferGeometry): THREE.BufferGeometry => taped(() => {
  const g = make();
  // Points that nothing uses any more are left out.
  const index = g.index!.array, to = new Map<number, number>(), used: number[] = [];
  const short = Array.from(index, (i) => { let k = to.get(i); if (k === undefined) { k = used.length; to.set(i, k); used.push(i); } return k; });
  const small = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) { const a = g.getAttribute(name).array; small.setAttribute(name, new THREE.BufferAttribute(Float32Array.from(used.flatMap((i) => [a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!])), 3)); }
  if (g.hasAttribute('arm')) { const a = g.getAttribute('arm').array; small.setAttribute('arm', new THREE.BufferAttribute(Float32Array.from(used.flatMap((i) => [a[i * 2]!, a[i * 2 + 1]!])), 2)); }
  small.setIndex(new THREE.BufferAttribute(Uint32Array.from(short), 1));
  return small;
});
